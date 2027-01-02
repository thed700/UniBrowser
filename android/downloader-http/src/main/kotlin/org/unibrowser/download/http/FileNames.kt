package org.unibrowser.download.http

import java.io.File
import java.net.URI
import java.net.URLDecoder

internal object FileNames {
    private val bad = Regex("[\\\\/:*?\"<>|\\p{Cntrl}]")

    fun sanitize(name: String): String =
        name.replace(bad, "_").trim().trim('.').take(180).ifEmpty { "download" }

    fun fromContentDisposition(value: String?): String? {
        if (value == null) return null
        Regex("filename\\*\\s*=\\s*[^']*'[^']*'([^;]+)", RegexOption.IGNORE_CASE).find(value)?.let {
            return runCatching { URLDecoder.decode(it.groupValues[1].trim().trim('"'), "UTF-8") }.getOrNull()
        }
        return Regex("filename\\s*=\\s*\"?([^\";]+)\"?", RegexOption.IGNORE_CASE).find(value)?.groupValues?.get(1)?.trim()
    }

    fun fromUrl(url: String): String? = runCatching {
        val last = URI(url).rawPath.orEmpty().substringAfterLast('/')
        if (last.isEmpty()) null else URLDecoder.decode(last.replace("+", "%2B"), "UTF-8")
    }.getOrNull()

    fun choose(contentDisposition: String?, url: String, title: String?): String =
        sanitize(fromContentDisposition(contentDisposition) ?: fromUrl(url) ?: title ?: "download")

    /** name, name (1).ext, name (2).ext ... */
    fun unique(dir: File, name: String): File {
        var f = File(dir, name)
        if (!f.exists()) return f
        val base = name.substringBeforeLast('.', name)
        val ext = name.substringAfterLast('.', "").let { if (it.isEmpty()) "" else ".$it" }
        var i = 1
        while (f.exists()) { f = File(dir, "$base ($i)$ext"); i++ }
        return f
    }
}
