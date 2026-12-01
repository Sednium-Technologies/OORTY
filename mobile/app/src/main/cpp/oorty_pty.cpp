#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif

#include <jni.h>
#include <android/log.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>

#include <atomic>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

#define PTY_TAG "OortyPty"
#define PTY_LOGI(...) __android_log_print(ANDROID_LOG_INFO, PTY_TAG, __VA_ARGS__)
#define PTY_LOGW(...) __android_log_print(ANDROID_LOG_WARN, PTY_TAG, __VA_ARGS__)
#define PTY_LOGE(...) __android_log_print(ANDROID_LOG_ERROR, PTY_TAG, __VA_ARGS__)

extern char** environ;

namespace {

struct PtySession {
    int masterFd = -1;
    pid_t childPid = -1;
    bool closed = false;
};

std::mutex g_sessionsMutex;
std::unordered_map<int, PtySession> g_sessions;
std::atomic<int> g_nextHandle{1};

bool lookupSession(int handle, PtySession& out) {
    std::lock_guard<std::mutex> lock(g_sessionsMutex);
    auto it = g_sessions.find(handle);
    if (it == g_sessions.end() || it->second.closed || it->second.masterFd < 0) {
        return false;
    }
    out = it->second;
    return true;
}

std::vector<std::string> buildChildEnv(JNIEnv* env, jobjectArray envOverrides) {
    std::unordered_map<std::string, std::string> envMap;
    if (environ != nullptr) {
        for (char** ep = environ; *ep != nullptr; ++ep) {
            std::string entry(*ep);
            auto pos = entry.find('=');
            if (pos != std::string::npos) {
                envMap[entry.substr(0, pos)] = entry.substr(pos + 1);
            }
        }
    }

    envMap["TERM"] = "xterm-256color";
    envMap["COLORTERM"] = "truecolor";

    if (envOverrides != nullptr) {
        jsize count = env->GetArrayLength(envOverrides);
        for (jsize i = 0; i < count; ++i) {
            auto jstr = static_cast<jstring>(env->GetObjectArrayElement(envOverrides, i));
            if (jstr != nullptr) {
                const char* utf = env->GetStringUTFChars(jstr, nullptr);
                if (utf != nullptr) {
                    std::string entry(utf);
                    auto pos = entry.find('=');
                    if (pos != std::string::npos) {
                        envMap[entry.substr(0, pos)] = entry.substr(pos + 1);
                    }
                    env->ReleaseStringUTFChars(jstr, utf);
                }
                env->DeleteLocalRef(jstr);
            }
        }
    }

    std::vector<std::string> result;
    result.reserve(envMap.size());
    for (const auto& kv : envMap) {
        result.push_back(kv.first + "=" + kv.second);
    }
    return result;
}

int reapChildNonBlocking(pid_t pid, int* outExitCode) {
    if (pid <= 0) return -1;
    int status = 0;
    pid_t res = waitpid(pid, &status, WNOHANG);
    if (res == pid) {
        if (WIFEXITED(status)) {
            *outExitCode = WEXITSTATUS(status);
        } else if (WIFSIGNALED(status)) {
            *outExitCode = 128 + WTERMSIG(status);
        } else {
            *outExitCode = -1;
        }
        return 1;
    }
    return (res < 0 && errno == ECHILD) ? 1 : 0;
}

} // namespace

extern "C" {

JNIEXPORT jint JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_nativeOpenPty(
        JNIEnv* env,
        jclass /* clazz */,
        jstring jCwd,
        jint cols,
        jint rows,
        jobjectArray jEnvVars
) {
    std::string cwdStr;
    if (jCwd != nullptr) {
        const char* cwdChars = env->GetStringUTFChars(jCwd, nullptr);
        if (cwdChars != nullptr) {
            cwdStr = cwdChars;
            env->ReleaseStringUTFChars(jCwd, cwdChars);
        }
    }

    std::vector<std::string> envStrings = buildChildEnv(env, jEnvVars);
    std::vector<char*> envPtrs;
    envPtrs.reserve(envStrings.size() + 1);
    for (auto& s : envStrings) {
        envPtrs.push_back(const_cast<char*>(s.c_str()));
    }
    envPtrs.push_back(nullptr);

    int masterFd = open("/dev/ptmx", O_RDWR | O_NOCTTY | O_CLOEXEC);
    if (masterFd < 0) {
        PTY_LOGE("open(/dev/ptmx) failed: %s", strerror(errno));
        return -1;
    }

    if (grantpt(masterFd) != 0) {
        PTY_LOGE("grantpt failed: %s", strerror(errno));
        close(masterFd);
        return -1;
    }

    if (unlockpt(masterFd) != 0) {
        PTY_LOGE("unlockpt failed: %s", strerror(errno));
        close(masterFd);
        return -1;
    }

    char slaveName[128] = {0};
    if (ptsname_r(masterFd, slaveName, sizeof(slaveName)) != 0) {
        PTY_LOGE("ptsname_r failed: %s", strerror(errno));
        close(masterFd);
        return -1;
    }

    const unsigned short safeCols = cols > 0 ? static_cast<unsigned short>(cols) : 80;
    const unsigned short safeRows = rows > 0 ? static_cast<unsigned short>(rows) : 24;

    pid_t pid = fork();
    if (pid < 0) {
        PTY_LOGE("fork() failed: %s", strerror(errno));
        close(masterFd);
        return -1;
    }

    if (pid == 0) {
        // Child process: async-signal-safe setup only
        close(masterFd);

        if (setsid() < 0) {
            _exit(126);
        }

        int slaveFd = open(slaveName, O_RDWR);
        if (slaveFd < 0) {
            _exit(126);
        }

        ioctl(slaveFd, TIOCSCTTY, 0);

        struct winsize ws{};
        ws.ws_row = safeRows;
        ws.ws_col = safeCols;
        ws.ws_xpixel = 0;
        ws.ws_ypixel = 0;
        ioctl(slaveFd, TIOCSWINSZ, &ws);

        dup2(slaveFd, STDIN_FILENO);
        dup2(slaveFd, STDOUT_FILENO);
        dup2(slaveFd, STDERR_FILENO);
        if (slaveFd > STDERR_FILENO) {
            close(slaveFd);
        }

        if (!cwdStr.empty()) {
            chdir(cwdStr.c_str());
        }

        const char* shPath = "/system/bin/sh";
        char shArg0[] = "sh";
        char* argv[] = {shArg0, nullptr};
        execve(shPath, argv, envPtrs.data());
        _exit(127);
    }

    // Parent process: configure non-blocking I/O on masterFd
    int flags = fcntl(masterFd, F_GETFL, 0);
    if (flags >= 0) {
        fcntl(masterFd, F_SETFL, flags | O_NONBLOCK);
    }

    struct winsize ws{};
    ws.ws_row = safeRows;
    ws.ws_col = safeCols;
    ioctl(masterFd, TIOCSWINSZ, &ws);

    int handle = g_nextHandle.fetch_add(1);
    {
        std::lock_guard<std::mutex> lock(g_sessionsMutex);
        g_sessions[handle] = PtySession{masterFd, pid, false};
    }

    PTY_LOGI("Opened PTY handle=%d pid=%d slave=%s (%dx%d)", handle, pid, slaveName, safeCols, safeRows);
    return handle;
}

JNIEXPORT jbyteArray JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_nativeReadPty(
        JNIEnv* env,
        jclass /* clazz */,
        jint handle,
        jint timeoutMs
) {
    PtySession session;
    if (!lookupSession(handle, session)) {
        return nullptr;
    }

    struct pollfd pfd{};
    pfd.fd = session.masterFd;
    pfd.events = POLLIN;
    pfd.revents = 0;

    int pollRes;
    do {
        pollRes = poll(&pfd, 1, timeoutMs);
    } while (pollRes < 0 && errno == EINTR);

    if (pollRes < 0) {
        PTY_LOGW("poll error on handle=%d: %s", handle, strerror(errno));
        return nullptr;
    }

    if (pollRes == 0) {
        // Timeout with no data yet: check if child exited
        int exitCode = 0;
        if (reapChildNonBlocking(session.childPid, &exitCode) == 1) {
            return nullptr;
        }
        return env->NewByteArray(0);
    }

    if (pfd.revents & POLLIN) {
        uint8_t buffer[8192];
        std::vector<uint8_t> collected;
        collected.reserve(4096);

        while (collected.size() < 65536) {
            ssize_t n = read(session.masterFd, buffer, sizeof(buffer));
            if (n > 0) {
                collected.insert(collected.end(), buffer, buffer + n);
            } else if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
                break;
            } else if (n < 0 && errno == EINTR) {
                continue;
            } else {
                // EOF or EIO from slave closing
                if (collected.empty()) {
                    int exitCode = 0;
                    reapChildNonBlocking(session.childPid, &exitCode);
                    return nullptr;
                }
                break;
            }
        }

        jbyteArray out = env->NewByteArray(static_cast<jsize>(collected.size()));
        if (out != nullptr && !collected.empty()) {
            env->SetByteArrayRegion(
                    out,
                    0,
                    static_cast<jsize>(collected.size()),
                    reinterpret_cast<const jbyte*>(collected.data())
            );
        }
        return out;
    }

    if (pfd.revents & (POLLHUP | POLLERR | POLLNVAL)) {
        int exitCode = 0;
        reapChildNonBlocking(session.childPid, &exitCode);
        return nullptr;
    }

    return env->NewByteArray(0);
}

JNIEXPORT jint JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_nativeWritePty(
        JNIEnv* env,
        jclass /* clazz */,
        jint handle,
        jbyteArray jData
) {
    if (jData == nullptr) return -1;
    PtySession session;
    if (!lookupSession(handle, session)) {
        return -1;
    }

    jsize len = env->GetArrayLength(jData);
    if (len <= 0) return 0;

    std::vector<jbyte> buf(static_cast<size_t>(len));
    env->GetByteArrayRegion(jData, 0, len, buf.data());

    size_t totalWritten = 0;
    const uint8_t* ptr = reinterpret_cast<const uint8_t*>(buf.data());
    while (totalWritten < static_cast<size_t>(len)) {
        ssize_t written = write(session.masterFd, ptr + totalWritten, static_cast<size_t>(len) - totalWritten);
        if (written > 0) {
            totalWritten += static_cast<size_t>(written);
        } else if (written < 0 && errno == EINTR) {
            continue;
        } else if (written < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
            struct pollfd pfd{};
            pfd.fd = session.masterFd;
            pfd.events = POLLOUT;
            if (poll(&pfd, 1, 50) <= 0) {
                break;
            }
        } else {
            return -1;
        }
    }

    return static_cast<jint>(totalWritten);
}

JNIEXPORT jboolean JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_nativeResizePty(
        JNIEnv* /* env */,
        jclass /* clazz */,
        jint handle,
        jint cols,
        jint rows
) {
    PtySession session;
    if (!lookupSession(handle, session)) {
        return JNI_FALSE;
    }

    struct winsize ws{};
    ws.ws_col = cols > 0 ? static_cast<unsigned short>(cols) : 80;
    ws.ws_row = rows > 0 ? static_cast<unsigned short>(rows) : 24;
    int res = ioctl(session.masterFd, TIOCSWINSZ, &ws);
    return (res == 0) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_nativeSignalPty(
        JNIEnv* /* env */,
        jclass /* clazz */,
        jint handle,
        jint signal
) {
    PtySession session;
    if (!lookupSession(handle, session) || session.childPid <= 0) {
        return JNI_FALSE;
    }

    pid_t fgPgid = tcgetpgrp(session.masterFd);
    pid_t targetPgid = (fgPgid > 0) ? fgPgid : session.childPid;
    int res = kill(-targetPgid, signal);
    if (res != 0 && targetPgid != session.childPid) {
        res = kill(-session.childPid, signal);
    }
    return (res == 0) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jint JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_nativeClosePty(
        JNIEnv* /* env */,
        jclass /* clazz */,
        jint handle
) {
    PtySession session;
    {
        std::lock_guard<std::mutex> lock(g_sessionsMutex);
        auto it = g_sessions.find(handle);
        if (it == g_sessions.end()) {
            return -1;
        }
        session = it->second;
        g_sessions.erase(it);
    }

    if (session.masterFd >= 0) {
        close(session.masterFd);
    }

    int exitCode = 0;
    if (session.childPid > 0) {
        if (reapChildNonBlocking(session.childPid, &exitCode) == 0) {
            kill(-session.childPid, SIGHUP);
            kill(-session.childPid, SIGTERM);
            usleep(20000);
            if (reapChildNonBlocking(session.childPid, &exitCode) == 0) {
                kill(-session.childPid, SIGKILL);
                int status = 0;
                waitpid(session.childPid, &status, 0);
                if (WIFEXITED(status)) {
                    exitCode = WEXITSTATUS(status);
                } else if (WIFSIGNALED(status)) {
                    exitCode = 128 + WTERMSIG(status);
                }
            }
        }
    }

    PTY_LOGI("Closed PTY handle=%d exit=%d", handle, exitCode);
    return exitCode;
}

} // extern "C"
