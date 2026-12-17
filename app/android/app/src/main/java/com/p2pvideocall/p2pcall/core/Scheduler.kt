package com.p2pvideocall.p2pcall.core

import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

fun interface Cancelable {
    fun cancel()
}

/**
 * One serial queue for everything that changes call or connection state. Socket threads, WebRTC threads and
 * React Native threads only post work here, so the state machines never race with themselves.
 */
interface Scheduler {
    fun post(task: () -> Unit)
    fun postDelayed(delayMs: Long, task: () -> Unit): Cancelable
    fun shutdown()
}

class SerialScheduler(name: String = "p2pcall-signal") : Scheduler {
    private val executor = ScheduledThreadPoolExecutor(1) { r -> Thread(r, name).apply { isDaemon = true } }.apply {
        removeOnCancelPolicy = true
    }

    override fun post(task: () -> Unit) {
        if (executor.isShutdown) return
        try {
            executor.execute { runSafely(task) }
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            // shutting down: dropping the task is the right thing
        }
    }

    override fun postDelayed(delayMs: Long, task: () -> Unit): Cancelable {
        if (executor.isShutdown) return Cancelable { }
        val f: ScheduledFuture<*> = try {
            executor.schedule({ runSafely(task) }, delayMs, TimeUnit.MILLISECONDS)
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            return Cancelable { }
        }
        return Cancelable { f.cancel(false) }
    }

    override fun shutdown() {
        executor.shutdownNow()
    }

    private fun runSafely(task: () -> Unit) {
        try {
            task()
        } catch (t: Throwable) {
            // A bug in one task must not kill the queue. It is reported, not swallowed.
            System.err.println("p2pcall: task failed: $t")
            t.printStackTrace()
        }
    }
}
