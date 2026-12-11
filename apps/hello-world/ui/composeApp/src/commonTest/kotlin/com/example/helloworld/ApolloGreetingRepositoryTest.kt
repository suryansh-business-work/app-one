package com.example.helloworld

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.annotations.ApolloExperimental
import com.apollographql.apollo.api.Optional
import com.apollographql.apollo.testing.QueueTestNetworkTransport
import com.apollographql.apollo.testing.enqueueTestNetworkError
import com.apollographql.apollo.testing.enqueueTestResponse
import com.example.helloworld.di.graphqlUrl
import com.example.helloworld.graphql.GreetQuery
import com.example.helloworld.greeting.ApolloGreetingRepository
import com.example.helloworld.greeting.GreetOutcome
import com.example.helloworld.greeting.GreetingUnavailableException
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

@OptIn(ApolloExperimental::class)
class ApolloGreetingRepositoryTest {
    private val apollo = ApolloClient.Builder().networkTransport(QueueTestNetworkTransport()).build()
    private val repository = ApolloGreetingRepository(apollo)
    private val query = GreetQuery(name = Optional.present("Asha"))

    private fun data(
        typename: String,
        greeting: GreetQuery.OnGreeting? = null,
        invalid: GreetQuery.OnValidationError? = null,
    ) = GreetQuery.Data(GreetQuery.Greet(__typename = typename, onGreeting = greeting, onValidationError = invalid))

    @Test
    fun returnsTheGreeting() =
        runTest {
            apollo.enqueueTestResponse(query, data("Greeting", greeting = GreetQuery.OnGreeting("Hello, Asha!")))
            assertEquals(GreetOutcome.Greeted("Hello, Asha!"), repository.greet("Asha"))
        }

    @Test
    fun returnsTheFirstValidationMessage() =
        runTest {
            val fields = listOf(GreetQuery.Field("name", "Use 50 characters or fewer"))
            apollo.enqueueTestResponse(query, data("ValidationError", invalid = GreetQuery.OnValidationError(fields)))
            assertEquals(GreetOutcome.Invalid("Use 50 characters or fewer"), repository.greet("Asha"))
        }

    @Test
    fun failsOnAValidationErrorWithoutFields() =
        runTest {
            apollo.enqueueTestResponse(query, data("ValidationError", invalid = GreetQuery.OnValidationError(emptyList())))
            assertFailsWith<GreetingUnavailableException> { repository.greet("Asha") }
        }

    @Test
    fun failsOnAnUnknownResultType() =
        runTest {
            apollo.enqueueTestResponse(query, data("Mystery"))
            assertFailsWith<GreetingUnavailableException> { repository.greet("Asha") }
        }

    @Test
    fun failsWhenTheServerCannotBeReached() =
        runTest {
            apollo.enqueueTestNetworkError()
            assertFailsWith<GreetingUnavailableException> { repository.greet("Asha") }
        }

    @Test
    fun buildsTheGraphqlUrl() {
        assertEquals("https://hello.example.com/api/graphql", graphqlUrl("https://hello.example.com/"))
        assertEquals("http://10.0.2.2:8080/api/graphql", graphqlUrl("http://10.0.2.2:8080"))
    }
}
