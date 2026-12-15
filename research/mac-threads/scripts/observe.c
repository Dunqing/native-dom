// Sample only descendants of /usr/bin/time. No injection into a timed process.
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static FILE *samples, *threads;
static void visit(pid_t parent, unsigned long long ms, int snapshot) {
    pid_t pids[256];
    pids[0] = parent;
    int n = snapshot ? 1 : proc_listchildpids(parent, pids, sizeof pids);
    for (int i = 0; i < n; i++) {
        int pid = pids[i];
        struct proc_taskinfo t;
        struct rusage_info_v4 r;
        if (proc_pidinfo(pid, PROC_PIDTASKINFO, 0, &t, sizeof t) != sizeof t ||
            proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&r)) continue;
        char name[128] = {0};
        proc_name(pid, name, sizeof name);
        fprintf(samples, "%llu,%d,%d,%s,%llu,%llu,%d,%d,%d\n",
                ms, pid, parent, name, r.ri_phys_footprint, t.pti_resident_size,
                t.pti_threadnum, t.pti_numrunning, t.pti_csw);
        if (threads) {
            uint64_t ids[1024];
            int k = proc_pidinfo(pid, PROC_PIDLISTTHREADS, 0, ids, sizeof ids) / sizeof(uint64_t);
            for (int j = 0; j < k; j++) {
                struct proc_threadinfo th;
                if (proc_pidinfo(pid, PROC_PIDTHREADINFO, ids[j], &th, sizeof th) != sizeof th)
                    continue;
                fprintf(threads, "%llu,%d,%llu,%s,%llu,%llu,%d\n", ms, pid, ids[j],
                        th.pth_name, th.pth_user_time, th.pth_system_time, th.pth_run_state);
            }
        }
        if (!snapshot) visit(pid, ms, 0);
    }
}

int main(int argc, char **argv) {
    if (argc < 3 || !getenv("MAC_SAMPLES")) return 2;
    int snapshot = !strcmp(argv[1], "--snapshot");
    pid_t child = snapshot ? atoi(argv[2]) : fork();
    if (child < 0) return 3;
    if (!snapshot && child == 0) {
        execvp(argv[1], argv + 1);
        perror("exec");
        _exit(127);
    }
    samples = fopen(getenv("MAC_SAMPLES"), "w");
    if (!samples) return 4;
    fprintf(samples, "ms,pid,parent,name,footprint,rss,threads,running,switches\n");
    if (getenv("MAC_THREADS")) {
        threads = fopen(getenv("MAC_THREADS"), "w");
        if (!threads) return 4;
        fprintf(threads, "ms,pid,thread,name,user,system,state\n");
    }
    if (snapshot) {
        visit(child, 0, 1);
        return 0;
    }
    int status;
    unsigned long long start = clock_gettime_nsec_np(CLOCK_UPTIME_RAW);
    while (waitpid(child, &status, WNOHANG) == 0) {
        visit(child, (clock_gettime_nsec_np(CLOCK_UPTIME_RAW) - start) / 1000000, 0);
        fflush(samples);
        usleep(threads ? 20000 : 50000);
    }
    return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}
