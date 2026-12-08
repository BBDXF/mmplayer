// Native modules added by mmplayer on top of drawgui's "dg"/"host" modules.
// JS runs on the main thread only; worker threads (libmpv wakeup callback, curl
// workers) only call dg_wake()/dg_post_user_event() and queue data under a mutex.
#pragma once

#include <quickjs.h>

#include <string>

#include "drawgui/abi/drawgui.h"

namespace mm {

// provided by host.cpp
dg_app_t* host_app();
double now_ms();

// each registers the native module of the same name ("mpv", "http", "sys")
bool register_mpv(JSContext* ctx);
bool register_http(JSContext* ctx);
bool register_sys(JSContext* ctx);
bool register_tags(JSContext* ctx);
bool register_media(JSContext* ctx);
bool register_plugin(JSContext* ctx);

// Main-thread pumps, called by the host loop after every wake-up. They run JS
// callbacks; return false when a callback left an exception pending.
bool pump_mpv(JSContext* ctx);
bool pump_http(JSContext* ctx);
bool pump_media(JSContext* ctx);
bool pump_plugin(JSContext* ctx);
// Absolute now_ms() deadline the loop must wake at, or -1.
double mpv_next_deadline();

// Stops worker threads / destroys the player. Call before dg_app_destroy().
void shutdown_mpv(JSContext* ctx);
void shutdown_http(JSContext* ctx);
void shutdown_media(JSContext* ctx);
void shutdown_plugin(JSContext* ctx);

std::string exe_dir();

}  // namespace mm
