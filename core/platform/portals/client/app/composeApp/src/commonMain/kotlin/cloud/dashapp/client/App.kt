package cloud.dashapp.client

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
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

/** The whole app. Platform entry points create the [Platform] and call this. */
@Composable
fun App(
    platform: Platform,
    model: AppModel = remember(platform) { AppModel(platform.store, platform.engine) },
) {
    val theme by model.theme.collectAsState()
    val phase by model.phase.collectAsState()
    LaunchedEffect(model) { model.start() }
    LaunchedEffect(model) { DeepLinks.incoming.collect { model.onDeepLink(it) } }
    DashTheme(theme) {
        Box(Modifier.fillMaxSize().background(LocalDashPalette.current.page)) {
            when (val p = phase) {
                Phase.Starting -> CircularProgressIndicator(Modifier.align(Alignment.Center).testTag("starting"))
                is Phase.SignedOut -> SignInScreen(p.message) { platform.openUrl(model.beginSignIn()) }
                is Phase.Failed -> Message(p.message, "Try again") { model.loadSession() }
                is Phase.NoOrganization ->
                    Message(
                        "${p.session.user.email} is not in an organization with the client portal yet. " +
                            "Ask your DashApp contact to add you.",
                        "Sign out",
                    ) { model.signOut() }
                is Phase.Ready -> Shell(model, p, platform)
            }
        }
    }
}

@Composable
fun SignInScreen(
    message: String?,
    onSignIn: () -> Unit,
) {
    val p = LocalDashPalette.current
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().padding(32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(56.dp).background(p.accent, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
            Text("D", color = p.onAccent, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        }
        Text("DashApp Client", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(
            "Your projects, payments, support and growth in one place.",
            color = p.textSecondary,
            textAlign = TextAlign.Center,
        )
        message?.let { Text(it, color = p.error, textAlign = TextAlign.Center, modifier = Modifier.testTag("signin:message")) }
        Button(
            onClick = onSignIn,
            colors = ButtonDefaults.buttonColors(containerColor = p.button, contentColor = p.onButton),
            modifier = Modifier.testTag("signin"),
        ) { Text("Sign in with DashApp") }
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
