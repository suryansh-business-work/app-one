package cloud.dashapp.client

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import cloud.dashapp.sdui.NavItem
import cloud.dashapp.sdui.SignalBus
import cloud.dashapp.sdui.SignalFeed
import cloud.dashapp.sdui.compose.DashTheme
import cloud.dashapp.sdui.compose.LocalDashPalette
import cloud.dashapp.sdui.compose.ScreenEnvironment
import cloud.dashapp.sdui.compose.ScreenHost
import cloud.dashapp.sdui.compose.ThemeMode
import kotlinx.coroutines.launch

/** How long the splash shows at least, so the cloud's wave is seen once instead of flashing by. */
const val SPLASH_MS = 1200L

/** The whole app. Platform entry points create the [Platform] and call this. */
@Composable
fun App(
    platform: Platform,
    model: AppModel = remember(platform) { AppModel(platform.store, platform.engine) },
    splashMillis: Long = SPLASH_MS,
) {
    val theme by model.theme.collectAsState()
    val phase by model.phase.collectAsState()
    var splashing by remember { mutableStateOf(splashMillis > 0) }
    // Sign-in outlives the sign-in screen: success replaces that screen, and its scope with it, mid-way.
    val appScope = rememberCoroutineScope()
    LaunchedEffect(model) { model.start() }
    LaunchedEffect(model) { DeepLinks.incoming.collect { model.onDeepLink(it) } }
    LaunchedEffect(splashMillis) {
        delay(splashMillis)
        splashing = false
    }
    CompositionLocalProvider(LocalReducedMotion provides platform.reducedMotion) {
        DashTheme(theme) {
            Box(Modifier.fillMaxSize().background(LocalDashPalette.current.page)) {
                // The splash stays until both its minimum time and the session restore are over, then fades out.
                Crossfade(targetState = splashing || phase == Phase.Starting && !model.started, label = "splash") { splash ->
                    if (splash) SplashScreen() else Phases(phase, model, platform, appScope)
                }
            }
        }
    }
}

@Composable
private fun Phases(
    phase: Phase,
    model: AppModel,
    platform: Platform,
    appScope: CoroutineScope,
) {
    Box(Modifier.fillMaxSize()) {
        when (phase) {
            Phase.Starting -> CircularProgressIndicator(Modifier.align(Alignment.Center).testTag("starting"))
            is Phase.SignedOut ->
                SignInScreen(
                    message = phase.message,
                    onPassword = { email, password -> appScope.async { model.signInWithPassword(email, password) }.await() },
                    onBrowser = { platform.openUrl(model.beginSignIn()) },
                )
            is Phase.Failed -> Message(phase.message, "Try again") { model.loadSession() }
            is Phase.NoOrganization ->
                Message(
                    "${phase.session.user.email} is not in an organization with the client portal yet. " +
                        "Ask your DashApp contact to add you.",
                    "Sign out",
                ) { model.signOut() }
            is Phase.Ready -> Shell(model, phase, platform)
        }
    }
}

/**
 * Sign-in: email and password (the account DashApp created, whose details came by email), or the browser handoff
 * for single sign-on.
 */
@Composable
fun SignInScreen(
    message: String?,
    onPassword: suspend (email: String, password: String) -> String?,
    onBrowser: () -> Unit,
) {
    val p = LocalDashPalette.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var shown by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val submit: () -> Unit = {
        if (!busy) {
            busy = true
            problem = null
            focus.clearFocus()
            scope.launch {
                problem = onPassword(email, password)
                busy = false
            }
        }
    }
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(horizontal = 28.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        DashAppLogo(Modifier.width(132.dp))
        Wordmark()
        Text(
            "Your projects, payments, support and growth in one place.",
            color = p.textSecondary,
            textAlign = TextAlign.Center,
        )
        message?.let { Text(it, color = p.error, textAlign = TextAlign.Center, modifier = Modifier.testTag("signin:message")) }
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Email") },
            singleLine = true,
            enabled = !busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
            modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp).testTag("signin:email"),
        )
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password") },
            singleLine = true,
            enabled = !busy,
            visualTransformation = if (shown) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            trailingIcon = {
                TextButton(onClick = { shown = !shown }, modifier = Modifier.testTag("signin:show")) { Text(if (shown) "Hide" else "Show") }
            },
            modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp).testTag("signin:password"),
        )
        problem?.let { Text(it, color = p.error, textAlign = TextAlign.Center, modifier = Modifier.testTag("signin:error")) }
        Button(
            onClick = submit,
            enabled = !busy,
            colors = ButtonDefaults.buttonColors(containerColor = p.button, contentColor = p.onButton),
            modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp).height(48.dp).testTag("signin:submit"),
        ) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(20.dp), color = p.onButton, strokeWidth = 2.dp)
            } else {
                Text("Sign in")
            }
        }
        TextButton(onClick = onBrowser, enabled = !busy, modifier = Modifier.testTag("signin:browser")) {
            Text("Sign in with the browser", color = p.accentText)
        }
    }
}

@Composable
private fun Message(
    text: String,
    action: String,
    onAction: suspend () -> Unit,
) {
    val launcher = rememberCoroutineScope()
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().padding(32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(text, textAlign = TextAlign.Center)
        OutlinedButton(onClick = { launcher.launch { onAction() } }) { Text(action) }
    }
}

/** A plain glyph per destination: the app ships no icon font. */
private fun glyph(icon: String): String =
    when (icon) {
        "dashboard" -> "▦"
        "projects" -> "◧"
        "payments" -> "₹"
        "support" -> "✉"
        "insights" -> "↗"
        else -> "•"
    }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Shell(
    model: AppModel,
    ready: Phase.Ready,
    platform: Platform,
) {
    val nav by model.nav.collectAsState()
    val routes by model.routes.collectAsState()
    val route = routes.last()
    val snackbar = remember { SnackbarHostState() }
    val launcher = rememberCoroutineScope()
    val bus = remember(ready.org.slug) { SignalBus() }
    val org = ready.org.slug

    LaunchedEffect(org) { SignalFeed(bus, fetch = { model.api.signals(org, it) }).run().collect {} }
    LaunchedEffect(org) { bus.on(listOf("invoice.*", "ticket.*", "project.*")).collect { model.refreshNav() } }

    val env =
        remember(model, platform) {
            object : ScreenEnvironment {
                override fun navigate(route: String) = model.navigate(route)

                override fun back() {
                    model.back()
                }

                override fun openUrl(url: String) = platform.openUrl(url)

                override fun switchOrg(org: String) {
                    launcher.launch { model.selectOrg(org) }
                }

                override fun toast(
                    text: String,
                    tone: String,
                ) {
                    launcher.launch { snackbar.showSnackbar(text) }
                }
            }
        }

    val current = nav.items.firstOrNull { it.route == route }
    Scaffold(
        modifier = Modifier.safeDrawingPadding(),
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = LocalDashPalette.current.card),
                navigationIcon = {
                    if (routes.size > 1) {
                        TextButton(onClick = { model.back() }, modifier = Modifier.testTag("back")) { Text("←") }
                    }
                },
                title = { Text(current?.label ?: "DashApp", fontWeight = FontWeight.SemiBold) },
                actions = {
                    OrgSwitcher(ready) { launcher.launch { model.selectOrg(it) } }
                    AccountMenu(ready, model)
                },
            )
        },
        bottomBar = {
            if (nav.items.isNotEmpty()) {
                NavigationBar(containerColor = LocalDashPalette.current.card) {
                    nav.items.forEach { item -> NavEntry(item, selected = routes.first() == item.route) { model.navigate(item.route) } }
                }
            }
        },
    ) { padding ->
        ScreenHost(
            route = route,
            screensUrl = ApiClient.screensUrl(org),
            client = model.api,
            bus = bus,
            env = env,
            modifier = Modifier.padding(padding),
        )
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.NavEntry(
    item: NavItem,
    selected: Boolean,
    onClick: () -> Unit,
) {
    NavigationBarItem(
        selected = selected,
        onClick = onClick,
        modifier = Modifier.testTag("nav:${item.id}"),
        icon = {
            BadgedBox(badge = { item.badge?.let { Badge { Text(it.toString()) } } }) { Text(glyph(item.icon)) }
        },
        label = { Text(item.label, maxLines = 1) },
    )
}

/** The organization in the header; tap to switch to another of the person's organizations. */
@Composable
fun OrgSwitcher(
    ready: Phase.Ready,
    onPick: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box {
        TextButton(onClick = { open = true }, enabled = ready.session.orgs.size > 1, modifier = Modifier.testTag("org")) {
            Text(ready.org.name + if (ready.session.orgs.size > 1) " ▾" else "", maxLines = 1)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            ready.session.orgs.forEach { o ->
                DropdownMenuItem(
                    text = { Text(if (o.slug == ready.org.slug) "✓ ${o.name}" else o.name) },
                    onClick = {
                        open = false
                        onPick(o.slug)
                    },
                    modifier = Modifier.testTag("org:${o.slug}"),
                )
            }
        }
    }
}

@Composable
private fun AccountMenu(
    ready: Phase.Ready,
    model: AppModel,
) {
    var open by remember { mutableStateOf(false) }
    val theme by model.theme.collectAsState()
    Box {
        TextButton(onClick = { open = true }, modifier = Modifier.testTag("account")) {
            Text(ready.session.user.name.firstOrNull()?.uppercase() ?: "•")
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                Column {
                    Text(ready.session.user.name, fontWeight = FontWeight.SemiBold)
                    Text(ready.session.user.email, style = MaterialTheme.typography.bodySmall, color = LocalDashPalette.current.textMuted)
                }
            }
            HorizontalDivider()
            ThemeMode.entries.forEach { m ->
                DropdownMenuItem(
                    text = { Text((if (m == theme) "✓ " else "") + m.name) },
                    onClick = {
                        model.setTheme(m)
                        open = false
                    },
                    modifier = Modifier.testTag("theme:${m.name}"),
                )
            }
            HorizontalDivider()
            DropdownMenuItem(text = { Text("Sign out") }, onClick = {
                open = false
                model.signOut()
            }, modifier = Modifier.testTag("signout"))
        }
    }
}
