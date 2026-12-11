//! Public GraphQL API: health and the website contact form.

use crate::config::AppEnv;
use crate::leads::{FieldError as LeadFieldError, LeadRepo, NewLead};
use crate::security::RateLimiter;
use async_graphql::{
    Context, EmptySubscription, ErrorExtensions, InputObject, Object, Schema, SimpleObject, Union,
};
use mongodb::Database;
use mongodb::bson::doc;
use std::sync::Arc;
use std::time::Instant;

pub type ApiSchema = Schema<QueryRoot, MutationRoot, EmptySubscription>;

/// The caller's IP, added to each request by the HTTP handler.
pub struct ClientIp(pub String);

pub struct Services {
    pub db: Database,
    pub leads: LeadRepo,
    pub contact_limiter: RateLimiter,
}

pub fn build_schema(services: Arc<Services>, env: AppEnv) -> ApiSchema {
    let builder = Schema::build(QueryRoot, MutationRoot, EmptySubscription)
        .data(services)
        .limit_depth(8)
        .limit_complexity(100);
    match env {
        AppEnv::Production => builder
            .disable_introspection()
            .disable_suggestions()
            .finish(),
        AppEnv::Staging => builder.finish(),
    }
}

/// Service health.
#[derive(SimpleObject)]
pub struct Health {
    /// `ok` when the server and its database respond.
    status: String,
    /// Whether MongoDB answered a ping.
    database: bool,
}

pub struct QueryRoot;

#[Object]
impl QueryRoot {
    /// Reports whether the API and its database are up.
    async fn get_health(&self, ctx: &Context<'_>) -> Health {
        // build_schema always attaches the services.
        let services = ctx.data_unchecked::<Arc<Services>>();
        let db_ok = services.db.run_command(doc! { "ping": 1 }).await.is_ok();
        Health {
            status: if db_ok { "ok" } else { "degraded" }.to_owned(),
            database: db_ok,
        }
    }
}

/// What a visitor sends from the contact form.
#[derive(InputObject)]
pub struct SubmitContactInput {
    /// Full name, 2 to 100 characters.
    name: String,
    /// Reply-to email address.
    email: String,
    /// Optional company or team name.
    company: Option<String>,
    /// The message, 10 to 4000 characters.
    message: String,
    /// Hidden field. People leave it empty; bots that fill it are ignored.
    website: Option<String>,
}

/// The message was saved.
#[derive(SimpleObject)]
pub struct SubmitContactSuccess {
    /// Id of the saved lead.
    id: String,
}

/// One invalid field.
#[derive(SimpleObject)]
pub struct FieldError {
    /// Input field name.
    field: String,
    /// What to fix.
    message: String,
}

/// The input had invalid fields; nothing was saved.
#[derive(SimpleObject)]
pub struct ValidationError {
    /// One entry per invalid field.
    fields: Vec<FieldError>,
}

/// Too many messages from this address; try again later.
#[derive(SimpleObject)]
pub struct RateLimitedError {
    /// Seconds to wait before trying again.
    retry_after_seconds: u64,
}

/// Result of `submitContact`.
#[derive(Union)]
pub enum SubmitContactResult {
    Success(SubmitContactSuccess),
    Validation(ValidationError),
    RateLimited(RateLimitedError),
}

impl From<Vec<LeadFieldError>> for ValidationError {
    fn from(errs: Vec<LeadFieldError>) -> Self {
        Self {
            fields: errs
                .into_iter()
                .map(|e| FieldError {
                    field: e.field,
                    message: e.message,
                })
                .collect(),
        }
    }
}

pub struct MutationRoot;

#[Object]
impl MutationRoot {
    /// Saves a contact-form message as a new lead.
    async fn submit_contact(
        &self,
        ctx: &Context<'_>,
        input: SubmitContactInput,
    ) -> async_graphql::Result<SubmitContactResult> {
        let services = ctx.data_unchecked::<Arc<Services>>();
        let ip = ctx
            .data_opt::<ClientIp>()
            .map_or("unknown", |c| c.0.as_str());
        if let Err(wait) = services.contact_limiter.check(ip, Instant::now()) {
            return Ok(SubmitContactResult::RateLimited(RateLimitedError {
                retry_after_seconds: wait,
            }));
        }
        if input
            .website
            .as_deref()
            .is_some_and(|w| !w.trim().is_empty())
        {
            // Honeypot filled: answer like a success so bots learn nothing, and store nothing.
            tracing::info!(ip, "contact form honeypot triggered");
            return Ok(SubmitContactResult::Success(SubmitContactSuccess {
                id: String::new(),
            }));
        }
        let lead = match NewLead::parse(
            &input.name,
            &input.email,
            input.company.as_deref(),
            &input.message,
        ) {
            Ok(lead) => lead,
            Err(errs) => return Ok(SubmitContactResult::Validation(errs.into())),
        };
        let id = services.leads.insert(lead, "website").await.map_err(|e| {
            tracing::error!(error = %e, "saving lead failed");
            async_graphql::Error::new("Could not save your message. Please try again.")
                .extend_with(|_, ext| ext.set("code", "INTERNAL"))
        })?;
        tracing::info!(lead_id = %id, "lead created");
        Ok(SubmitContactResult::Success(SubmitContactSuccess {
            id: id.to_hex(),
        }))
    }
}
