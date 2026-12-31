package org.unibrowser.download.http

import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals

class FileNamesTest {
    @Test fun contentDisposition() {
        assertEquals("a b.mp4", FileNames.fromContentDisposition("attachment; filename=\"a b.mp4\""))
        assertEquals("héllo.mp4", FileNames.fromContentDisposition("attachment; filename*=UTF-8''h%C3%A9llo.mp4"))
    }
    @Test fun fromUrl() = assertEquals("clip file.mp4", FileNames.fromUrl("https://x.com/a/clip%20file.mp4?x=1"))
    @Test fun sanitize() = assertEquals("a_b_c", FileNames.sanitize("a/b:c"))
    @Test fun choosePrefersHeader() = assertEquals("x.mp4", FileNames.choose("attachment; filename=x.mp4", "https://a/b.bin", null))
    @Test fun uniqueNames() {
        val d = Files.createTempDirectory("uni").toFile()
        java.io.File(d, "a.txt").writeText("1")
        assertEquals("a (1).txt", FileNames.unique(d, "a.txt").name)
        d.deleteRecursively()
    }
}
