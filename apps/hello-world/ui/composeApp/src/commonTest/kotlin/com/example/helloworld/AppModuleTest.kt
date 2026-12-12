package com.example.helloworld

import com.example.helloworld.di.appModule
import com.example.helloworld.greeting.ApolloGreetingRepository
import com.example.helloworld.greeting.GreetingRepository
import org.koin.dsl.koinApplication
import kotlin.test.Test
import kotlin.test.assertIs

class AppModuleTest {
    @Test
    fun wiresTheApolloRepository() {
        val koin = koinApplication { modules(appModule) }.koin
        assertIs<ApolloGreetingRepository>(koin.get<GreetingRepository>())
    }
}
