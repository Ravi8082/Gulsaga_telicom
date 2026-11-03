// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

package com.vaani.crm.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Insights
import androidx.compose.material.icons.outlined.People
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Today
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.vaani.crm.data.AppContainer
import com.vaani.crm.data.SessionState
import com.vaani.crm.ui.theme.VaaniTheme

private const val ROUTE_MY_DAY = "myday"
private const val ROUTE_TASKS = "tasks"
private const val ROUTE_LEADS = "leads"
private const val ROUTE_TEAM = "team"
private const val ROUTE_OPERATIONS = "operations"
private const val ROUTE_ACCOUNT = "account"
private const val ROUTE_LEAD_DETAIL = "lead/{leadId}"

private data class Tab(val route: String, val label: String, val icon: ImageVector)

@Composable
fun AppRoot(container: AppContainer) {
    val sessionState by container.session.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { container.session.restore() }

    VaaniTheme {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            when (sessionState) {
                SessionState.Loading -> LoadingBlock("Opening Vaani…")
                SessionState.SignedOut -> LoginScreen(container)
                is SessionState.SignedIn -> SignedInShell(container)
            }
        }
    }
}

@Composable
private fun SignedInShell(container: AppContainer) {
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val route = backStack?.destination?.route
    val context = LocalContext.current
    val me = container.session.me()

    LaunchedEffect(me?.user?.id) {
        container.push.register(context)
    }

    val canLeadList = container.session.has("leads.view.own") ||
        container.session.has("leads.view.team") ||
        container.session.has("leads.view.all")
    val canTeam = container.session.has("reports.view") || container.session.has("calls.view.team")
    val canOperations = container.session.has("reports.view") && container.session.has("calls.view.all")

    val tabs = buildList {
        add(Tab(ROUTE_MY_DAY, "My Day", Icons.Outlined.Today))
        add(Tab(ROUTE_TASKS, "Tasks", Icons.Outlined.Checklist))
        if (canLeadList) add(Tab(ROUTE_LEADS, "Leads", Icons.Outlined.People))
        if (canTeam) add(Tab(ROUTE_TEAM, "Team", Icons.Outlined.Groups))
        if (canOperations) add(Tab(ROUTE_OPERATIONS, "Ops", Icons.Outlined.Insights))
        add(Tab(ROUTE_ACCOUNT, "Account", Icons.Outlined.Person))
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                tabs.forEach { tab ->
                    NavigationBarItem(
                        selected = route == tab.route,
                        onClick = {
                            if (route == tab.route) return@NavigationBarItem
                            navController.navigate(tab.route) {
                                popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = { Icon(tab.icon, contentDescription = null) },
                        label = { Text(tab.label) },
                    )
                }
            }
        },
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = ROUTE_MY_DAY,
            modifier = Modifier.padding(innerPadding),
        ) {
            composable(ROUTE_MY_DAY) {
                MyDayScreen(container, onOpenLead = { navController.navigate("lead/$it") })
            }
            composable(ROUTE_TASKS) {
                TasksScreen(container, onOpenLead = { navController.navigate("lead/$it") })
            }
            if (canLeadList) {
                composable(ROUTE_LEADS) {
                    LeadsScreen(container, onOpenLead = { navController.navigate("lead/$it") })
                }
            }
            composable(
                route = ROUTE_LEAD_DETAIL,
                arguments = listOf(navArgument("leadId") { type = NavType.StringType }),
            ) { entry ->
                LeadDetailScreen(
                    container = container,
                    leadId = entry.arguments?.getString("leadId").orEmpty(),
                    onBack = { navController.popBackStack() },
                )
            }
            if (canTeam) composable(ROUTE_TEAM) { TeamScreen(container) }
            if (canOperations) composable(ROUTE_OPERATIONS) { OperationsScreen(container) }
            composable(ROUTE_ACCOUNT) { AccountScreen(container) }
        }
    }
}
