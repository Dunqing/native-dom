// Sample the process tree under a command with libproc: footprint, RSS, thread
// counts and the kernel's cumulative per-process counters (rusage v6):
// CPU time split into P-core and all cores, runnable (waiting) time,
// instructions and cycles. Counters are cumulative, so the last sample of each
// PID gives its totals up to at most one interval before it exited.
#include <libproc.h>
#include <mach/mach_time.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static FILE *out;
static double tick; // ns per mach absolute time unit

static void visit(pid_t parent, unsigned long long ms, int self) {
    pid_t pids[512];
    pids[0] = parent;
    int n = self ? 1 : proc_listchildpids(parent, pids, sizeof pids);
    for (int i = 0; i < n; i++) {
        int pid = pids[i];
        struct proc_taskinfo t;
        struct rusage_info_v6 r;
        if (proc_pidinfo(pid, PROC_PIDTASKINFO, 0, &t, sizeof t) != sizeof t ||
            proc_pid_rusage(pid, RUSAGE_INFO_V6, (rusage_info_t *)&r)) continue;
        char name[128] = {0};
        proc_name(pid, name, sizeof name);
        fprintf(out,
                "%llu,%d,%d,%s,%llu,%llu,%d,%d,%.0f,%.0f,%.0f,%.0f,%.0f,%llu,%llu,%llu,%llu,%llu,%llu\n",
                ms, pid, parent, name, r.ri_phys_footprint, t.pti_resident_size,
                t.pti_threadnum, t.pti_numrunning, r.ri_user_time * tick, r.ri_system_time * tick,
                r.ri_user_ptime * tick, r.ri_system_ptime * tick, r.ri_runnable_time * tick,
                r.ri_instructions, r.ri_cycles, r.ri_pinstructions, r.ri_pcycles,
                r.ri_lifetime_max_phys_footprint, r.ri_energy_nj);
        if (!self) visit(pid, ms, 0);
    }
}

int main(int argc, char **argv) {
    if (argc < 2 || !getenv("RW_SAMPLES")) return 2;
    mach_timebase_info_data_t tb;
    mach_timebase_info(&tb);
    tick = (double)tb.numer / tb.denom;
    int interval = getenv("RW_INTERVAL_MS") ? atoi(getenv("RW_INTERVAL_MS")) : 20;
    pid_t child = fork();
    if (child < 0) return 3;
    if (child == 0) {
        execvp(argv[1], argv + 1);
        perror("exec");
        _exit(127);
    }
    out = fopen(getenv("RW_SAMPLES"), "w");
    if (!out) return 4;
    fprintf(out, "ms,pid,parent,name,footprint,rss,threads,running,user_ns,sys_ns,puser_ns,psys_ns,"
                 "runnable_ns,instructions,cycles,pinstructions,pcycles,max_footprint,energy_nj\n");
    int status;
    unsigned long long start = clock_gettime_nsec_np(CLOCK_UPTIME_RAW);
    while (waitpid(child, &status, WNOHANG) == 0) {
        visit(child, (clock_gettime_nsec_np(CLOCK_UPTIME_RAW) - start) / 1000000, 0);
        fflush(out);
        usleep(interval * 1000);
    }
    return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}
