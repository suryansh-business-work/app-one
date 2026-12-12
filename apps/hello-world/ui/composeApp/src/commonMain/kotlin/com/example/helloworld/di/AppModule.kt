package com.example.helloworld.di

import com.apollographql.apollo.ApolloClient
import com.example.helloworld.BuildKonfig
import com.example.helloworld.greeting.ApolloGreetingRepository
import com.example.helloworld.greeting.GreetingRepository
import com.example.helloworld.greeting.GreetingViewModel
import org.koin.core.module.dsl.viewModelOf
import org.koin.dsl.module

/** The GraphQL endpoint for a server address such as `https://hello.example.com`. */
fun graphqlUrl(apiUrl: String): String = apiUrl.trimEnd('/') + "/api/graphql"

/** Production wiring: Apollo against [BuildKonfig.API_URL]. */
val appModule =
    module {
        single { ApolloClient.Builder().serverUrl(graphqlUrl(BuildKonfig.API_URL)).build() }
        single<GreetingRepository> { ApolloGreetingRepository(get()) }
        viewModelOf(::GreetingViewModel)
    }
