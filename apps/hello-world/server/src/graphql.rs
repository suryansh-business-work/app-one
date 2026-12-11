//! Public GraphQL API: the greeting and health. Nothing here writes to the database.

use crate::config::AppEnv;
use crate::greeting;
use async_graphql::{
    Context, EmptyMutation, EmptySubscription, Object, Schema, SimpleObject, Union,
};
use mongodb::Database;
use mongodb::bson::doc;

pub type ApiSchema = Schema<QueryRoot, EmptyMutation, EmptySubscription>;

pub fn build_schema(db: Database, env: AppEnv) -> ApiSchema {
    let builder = Schema::build(QueryRoot, EmptyMutation, EmptySubscription)
        .data(db)
        .limit_depth(8)
        .limit_complexity(50);
    match env {
        AppEnv::Production => builder
            .disable_introspection()
            .disable_suggestions()
            .finish(),
        AppEnv::Staging => builder.finish(),
    }
}

/// Whether MongoDB answers a ping.
pub async fn database_up(db: &Database) -> bool {
    db.run_command(doc! { "ping": 1 }).await.is_ok()
}

/// Service health.
#[derive(SimpleObject)]
pub struct Health {
    /// `ok` when the server and its database respond, `degraded` otherwise.
    status: String,
    /// Whether MongoDB answered a ping.
    database: bool,
}

/// The greeting.
#[derive(SimpleObject)]
pub struct Greeting {
    /// For example "Hello, Asha!".
    message: String,
}

/// One invalid field.
#[derive(SimpleObject)]
pub struct FieldError {
    /// Input field name.
    field: String,
    /// What to fix.
    message: String,
}

/// The input had invalid fields.
#[derive(SimpleObject)]
pub struct ValidationError {
    /// One entry per invalid field.
    fields: Vec<FieldError>,
}

/// Result of `greet`.
#[derive(Union)]
pub enum GreetResult {
    Greeting(Greeting),
    Validation(ValidationError),
}

pub struct QueryRoot;

#[Object]
impl QueryRoot {
    /// Greets `name`, or the world when it is empty or missing. At most 50 characters, no control characters.
    async fn greet(&self, name: Option<String>) -> GreetResult {
        match greeting::greet(name.as_deref()) {
            Ok(message) => GreetResult::Greeting(Greeting { message }),
            Err(e) => GreetResult::Validation(ValidationError {
                fields: vec![FieldError {
                    field: "name".to_owned(),
                    message: e.message.to_owned(),
                }],
            }),
        }
    }

    /// Reports whether the API and its database are up.
    async fn get_health(&self, ctx: &Context<'_>) -> Health {
        // build_schema always attaches the database.
        let up = database_up(ctx.data_unchecked::<Database>()).await;
        Health {
            status: if up { "ok" } else { "degraded" }.to_owned(),
            database: up,
        }
    }
}
