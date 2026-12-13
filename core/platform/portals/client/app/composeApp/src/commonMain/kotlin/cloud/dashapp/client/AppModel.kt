package cloud.dashapp.client

import cloud.dashapp.sdui.Nav
import cloud.dashapp.sdui.compose.ThemeMode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

sealed interface Phase {
    data object Starting : Phase

    /** Signed out; [message] says why when it was not the person's choice. */
    data class SignedOut(
        val message: String? = null,
    ) : Phase

    data class Failed(
        val message: String,
    ) : Phase

    /** Signed in but no organization opens the client portal for this person. */
    data class NoOrganization(
        val session: Session,
    ) : Phase

    data class Ready(
        val session: Session,
        val org: SessionOrg,
    ) : Phase
}

/**
 * The app's state: sign-in, the organization and the route stack. Plain logic over [ApiClient] and a [SecureStore],
 * so every rule is unit-tested; the composables only draw it.
 */
@Suppress("TooManyFunctions") // one small method per thing the person can do; splitting would scatter the state
class AppModel(
    private val store: SecureStore,
    engine: io.ktor.client.engine.HttpClientEngine,
    private val newState: () -> String = { SignIn.newState() },
    base: String = Config.BASE_URL,
    authBase: String = Config.AUTH_URL,
) {
    private val phaseFlow = MutableStateFlow<Phase>(Phase.Starting)
    val phase: StateFlow<Phase> = phaseFlow.asStateFlow()

    private val navFlow = MutableStateFlow(Nav())
    val nav: StateFlow<Nav> = navFlow.asStateFlow()

    private val stack = MutableStateFlow(listOf(HOME))
    val routes: StateFlow<List<String>> = stack.asStateFlow()

    private val themeFlow =
        MutableStateFlow(store[SecureStore.THEME]?.let { t -> ThemeMode.entries.firstOrNull { it.name == t } } ?: ThemeMode.System)
    val theme: StateFlow<ThemeMode> = themeFlow.asStateFlow()

    val api = ApiClient(engine, token = { store[SecureStore.TOKEN] }, onUnauthorized = ::expired, base = base, authBase = authBase)

    val route: String get() = stack.value.last()

    /** True once the first restore has finished: later loads show a spinner, not the splash. */
    var started = false
        private set

    /** Restores the saved session, if any. */
    suspend fun start() {
        if (store[SecureStore.TOKEN] == null) {
            phaseFlow.value = Phase.SignedOut()
        } else {
            loadSession()
        }
        started = true
    }

    /** The handoff URL to open in the browser; remembers its one-time state (kept across the app being killed). */
    fun beginSignIn(base: String = Config.BASE_URL): String {
        val state = newState()
        store[SecureStore.PENDING_STATE] = state
        return SignIn.handoffUrl(state, base)
    }

    /** A link arrived. Sign-in callbacks for this device's request sign in; anything else is ignored. */
    suspend fun onDeepLink(uri: String): SignInResult {
        val result = SignIn.complete(uri, store[SecureStore.PENDING_STATE])
        if (result is SignInResult.Token) {
            store[SecureStore.PENDING_STATE] = null
            store[SecureStore.TOKEN] = result.token
            loadSession()
        }
        return result
    }

    /**
     * Signs in with an email and password (checked here first, then by the super-admin). Answers the problem to show
     * under the form, or null once signed in.
     */
    suspend fun signInWithPassword(
        email: String,
        password: String,
    ): String? {
        val address = email.trim()
        val problem =
            when {
                address.isEmpty() -> "Enter your email address."
                !EMAIL.matches(address) -> "Enter a valid email address, like name@company.com."
                password.isEmpty() -> "Enter your password."
                else -> null
            }
        if (problem != null) return problem
        val result =
            try {
                api.passwordToken(address, password)
            } catch (e: CancellationException) {
                throw e
            } catch (
                @Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception,
            ) {
                return "DashApp could not be reached. Check your connection and try again."
            }
        return when (result) {
            is PasswordResult.Refused -> result.message
            is PasswordResult.Granted -> {
                store[SecureStore.PENDING_STATE] = null
                store[SecureStore.TOKEN] = result.token
                loadSession()
                null
            }
        }
    }

    suspend fun loadSession() {
        phaseFlow.value = Phase.Starting
        try {
            val session = api.session()
            val saved = store[SecureStore.ORG]
            val org = session.orgs.firstOrNull { it.slug == saved } ?: session.orgs.firstOrNull()
            if (org == null) {
                phaseFlow.value = Phase.NoOrganization(session)
            } else {
                open(session, org)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (e.status != UNAUTHORIZED) phaseFlow.value = Phase.Failed(e.message ?: "")
        } catch (
            @Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception,
        ) {
            phaseFlow.value = Phase.Failed("DashApp could not be reached. Check your connection and try again.")
        }
    }

    private suspend fun open(
        session: Session,
        org: SessionOrg,
    ) {
        store[SecureStore.ORG] = org.slug
        stack.value = listOf(HOME)
        navFlow.value = Nav()
        phaseFlow.value = Phase.Ready(session, org)
        refreshNav()
    }

    /** Switches to another of the person's organizations; unknown slugs are ignored. */
    suspend fun selectOrg(slug: String) {
        val ready = phaseFlow.value as? Phase.Ready ?: return
        val org = ready.session.orgs.firstOrNull { it.slug == slug && slug != ready.org.slug }
        if (org != null) open(ready.session, org)
    }

    /** Badges and items follow the server; a failure keeps the last navigation. */
    suspend fun refreshNav() {
        val ready = phaseFlow.value as? Phase.Ready ?: return
        try {
            navFlow.value = api.nav(ready.org.slug)
        } catch (e: CancellationException) {
            throw e
        } catch (
            @Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception,
        ) {
            // keep the last navigation
        }
    }

    /** A top-level destination replaces the stack; any other route is pushed. */
    fun navigate(route: String) {
        val r = route.trim('/').ifEmpty { HOME }
        stack.value =
            if (navFlow.value.items.any { it.route == r } || r == HOME) {
                listOf(r)
            } else if (stack.value.last() == r) {
                stack.value
            } else {
                stack.value + r
            }
    }

    /** False when there is nowhere to go back to (the platform may close the app). */
    fun back(): Boolean {
        if (stack.value.size <= 1) return false
        stack.value = stack.value.dropLast(1)
        return true
    }

    fun setTheme(mode: ThemeMode) {
        themeFlow.value = mode
        store[SecureStore.THEME] = mode.name
    }

    fun signOut(message: String? = null) {
        store[SecureStore.TOKEN] = null
        store[SecureStore.ORG] = null
        stack.value = listOf(HOME)
        navFlow.value = Nav()
        phaseFlow.value = Phase.SignedOut(message)
    }

    private fun expired() {
        if (phaseFlow.value !is Phase.SignedOut) signOut("Your sign-in has ended. Sign in again.")
    }

    companion object {
        const val HOME = "dashboard"
        private const val UNAUTHORIZED = 401
        private val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")
    }
}
