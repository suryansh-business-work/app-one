package com.example.helloworld

import androidx.compose.runtime.Composable
import com.example.helloworld.di.appModule
import com.example.helloworld.greeting.GreetingRoute
import com.example.helloworld.theme.HelloTheme
import org.koin.compose.KoinApplication
import org.koin.core.module.Module
import org.koin.dsl.koinConfiguration

/** The whole app: Koin, the theme and the greeting screen. Tests pass their own [modules]. */
@Composable
fun App(modules: List<Module> = listOf(appModule)) {
    KoinApplication(configuration = koinConfiguration { modules(modules) }) {
        HelloTheme {
            GreetingRoute()
        }
    }
}
