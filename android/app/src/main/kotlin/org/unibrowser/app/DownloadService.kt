package org.unibrowser.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import org.unibrowser.model.DownloadState

/** Foreground service: keeps the process (and the download queue inside it) alive while tasks run. */
class DownloadService : Service() {
    private var watcher: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.download_channel), NotificationManager.IMPORTANCE_LOW))
        }
        ServiceCompat.startForeground(this, ID, notification("Starting…"), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)

        val container = (application as UniBrowserApp).container
        watcher?.cancel()
        watcher = container.scope.launch {
            container.queue.tasks.map { list ->
                list.filter { it.state == DownloadState.Downloading || it.state == DownloadState.Queued }
            }.collect { active ->
                if (active.isEmpty()) {
                    stopSelf()
                } else {
                    val done = active.sumOf { it.progress.bytesDone }
                    val total = active.sumOf { it.progress.bytesTotal ?: 0L }
                    val pct = if (total > 0) " · ${(done * 100 / total).toInt()}%" else ""
                    nm.notify(ID, notification("${active.size} download(s)$pct"))
                }
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() { watcher?.cancel(); super.onDestroy() }

    private fun notification(text: String): Notification =
        NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("UniBrowser")
            .setContentText(text)
            .setOngoing(true)
            .build()

    private companion object { const val CHANNEL = "downloads"; const val ID = 1 }
}
