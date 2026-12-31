package org.unibrowser.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import org.unibrowser.app.BrowserViewModel
import org.unibrowser.model.DownloadState
import org.unibrowser.model.DownloadTask
import org.unibrowser.model.MediaCandidate

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UniBrowserScreen(vm: BrowserViewModel) {
    val tabs by vm.browser.tabs.collectAsStateWithLifecycle()
    val activeId by vm.browser.activeTabId.collectAsStateWithLifecycle()
    val candidates by vm.candidates.collectAsStateWithLifecycle()
    val tasks by vm.queue.tasks.collectAsStateWithLifecycle()
    val active = tabs.firstOrNull { it.id == activeId }
    var showSheet by remember { mutableStateOf(false) }

    BackHandler(enabled = active?.canGoBack == true) { activeId?.let(vm.browser::goBack) }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        // Address bar
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { activeId?.let(vm.browser::goBack) }, enabled = active?.canGoBack == true) { Text("←") }
            TextButton(onClick = { activeId?.let(vm.browser::reload) }) { Text("⟳") }
            var text by remember(active?.url) { mutableStateOf(active?.url.orEmpty()) }
            OutlinedTextField(
                value = text, onValueChange = { text = it },
                modifier = Modifier.weight(1f), singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { activeId?.let { vm.browser.load(it, text) } }),
            )
            TextButton(onClick = { showSheet = true }) { Text("⬇ ${candidates.size}") }
        }
        if (active?.loading == true) LinearProgressIndicator(Modifier.fillMaxWidth())

        // Tabs
        LazyRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp)) {
            items(tabs, key = { it.id }) { tab ->
                val selected = tab.id == activeId
                FilledTonalButton(onClick = { vm.browser.activate(tab.id) }, enabled = !selected) {
                    Text(tab.title.take(18), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("  ✕", modifier = Modifier.clickable { vm.browser.closeTab(tab.id) })
                }
            }
            item { TextButton(onClick = { vm.browser.openTab("https://duckduckgo.com") }) { Text("+") } }
        }

        // Page
        Box(Modifier.weight(1f).fillMaxWidth()) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx -> vm.gecko.createView(ctx) },
                update = { view -> activeId?.let { vm.gecko.attach(view, it) } },
            )
        }
    }

    if (showSheet) {
        ModalBottomSheet(onDismissRequest = { showSheet = false }) {
            SheetContent(
                pageUrl = active?.url.orEmpty(),
                pageTitle = active?.title,
                candidates = candidates,
                tasks = tasks,
                onDownload = vm::download,
                onPage = { audio -> active?.let { vm.downloadPage(it.url, it.title, audio) } },
                onPause = vm.queue::pause, onResume = vm.queue::resume, onCancel = vm.queue::cancel, onRemove = vm.queue::remove,
            )
        }
    }
}

@Composable
private fun SheetContent(
    pageUrl: String, pageTitle: String?, candidates: List<MediaCandidate>, tasks: List<DownloadTask>,
    onDownload: (MediaCandidate) -> Unit, onPage: (Boolean) -> Unit,
    onPause: (String) -> Unit, onResume: (String) -> Unit, onCancel: (String) -> Unit, onRemove: (String) -> Unit,
) {
    LazyColumn(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { Text("This page", style = MaterialTheme.typography.titleSmall) }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { onPage(false) }, enabled = pageUrl.startsWith("http")) { Text("Video (yt-dlp)") }
                FilledTonalButton(onClick = { onPage(true) }, enabled = pageUrl.startsWith("http")) { Text("MP3") }
            }
        }
        item { Text("Detected streams (${candidates.size})", style = MaterialTheme.typography.titleSmall) }
        if (candidates.isEmpty()) item { Text("Nothing yet. Play a video on the page.", style = MaterialTheme.typography.bodySmall) }
        items(candidates, key = { it.id }) { c ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Text(c.url, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${c.kind.name.lowercase()}${c.sizeBytes?.let { " · ${it / 1024 / 1024} MB" } ?: ""}", style = MaterialTheme.typography.bodySmall)
                    TextButton(onClick = { onDownload(c) }) { Text("Download") }
                }
            }
        }
        item { Text("Downloads (${tasks.size})", style = MaterialTheme.typography.titleSmall) }
        items(tasks.sortedByDescending { it.createdAt }, key = { it.id }) { t ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Text(t.title ?: t.source.url, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val total = t.progress.bytesTotal
                    if (total != null && total > 0) LinearProgressIndicator(progress = { (t.progress.bytesDone.toFloat() / total).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp))
                    Text("${t.engine.name.lowercase()} · ${t.state.name.lowercase()}${t.error?.let { " · $it" } ?: ""}", style = MaterialTheme.typography.bodySmall)
                    Row {
                        when (t.state) {
                            DownloadState.Downloading, DownloadState.Queued -> TextButton(onClick = { onPause(t.id) }) { Text("Pause") }
                            DownloadState.Paused, DownloadState.Failed -> TextButton(onClick = { onResume(t.id) }) { Text(if (t.state == DownloadState.Failed) "Retry" else "Resume") }
                            else -> {}
                        }
                        if (t.state in listOf(DownloadState.Downloading, DownloadState.Queued, DownloadState.Paused)) TextButton(onClick = { onCancel(t.id) }) { Text("Cancel") }
                        else TextButton(onClick = { onRemove(t.id) }) { Text("Remove") }
                    }
                }
            }
        }
        item { Box(Modifier.padding(24.dp)) }
    }
}
