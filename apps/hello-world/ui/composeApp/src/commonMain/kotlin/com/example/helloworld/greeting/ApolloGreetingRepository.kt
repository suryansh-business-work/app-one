package com.example.helloworld.greeting

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import com.example.helloworld.graphql.GreetQuery

/** [GreetingRepository] over the server's GraphQL API. */
class ApolloGreetingRepository(
    private val apollo: ApolloClient,
) : GreetingRepository {
    override suspend fun greet(name: String): GreetOutcome {
        val response = apollo.query(GreetQuery(name = Optional.present(name))).execute()
        val data = response.data ?: throw GreetingUnavailableException("No greeting in the response", response.exception)
        val result = data.greet
        val greeting = result.onGreeting
        if (greeting != null) return GreetOutcome.Greeted(greeting.message)
        val invalid = result.onValidationError ?: throw GreetingUnavailableException("Unknown result type ${result.__typename}")
        val problem = invalid.fields.firstOrNull() ?: throw GreetingUnavailableException("Validation error without fields")
        return GreetOutcome.Invalid(problem.message)
    }
}
