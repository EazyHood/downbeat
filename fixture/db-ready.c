/* Independent readiness producer for a fresh QNX 8 image or an empty local test directory.
 * This demonstrator opens only fixed sample paths and refuses pre-existing markers.
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
#else
#include <fcntl.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#ifdef __QNXNTO__
#include <sys/mman.h>
#endif
#endif

static int announce(const char *name, unsigned long delay) {
    char marker[64];
#ifdef _WIN32
    (void)snprintf(marker,sizeof marker,"db-%s",name);
    Sleep((DWORD)delay);
    HANDLE f = CreateFileA(marker,GENERIC_WRITE,0,NULL,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,NULL);
    if (f==INVALID_HANDLE_VALUE) return 3;
    return CloseHandle(f)?0:4;
#else
    struct timespec pending;
    pending.tv_sec = (time_t)(delay/1000);
    pending.tv_nsec = (long)(delay%1000)*1000000L;
    while (nanosleep(&pending,&pending)) {
        if (errno!=EINTR) return 2;
    }
#ifdef __QNXNTO__
    /* QNX exposes the POSIX shared memory namespace under /dev/shmem. */
    (void)snprintf(marker,sizeof marker,"/db-%s",name);
    int fd=shm_open(marker,O_CREAT|O_EXCL|O_RDWR,S_IRUSR|S_IWUSR);
#else
    (void)snprintf(marker,sizeof marker,"db-%s",name);
    int fd=open(marker,O_CREAT|O_EXCL|O_WRONLY,S_IRUSR|S_IWUSR);
#endif
    if (fd<0) return 3;
    return close(fd)==0 ? 0:4;
#endif
}
int main(int argc,char **argv) {
    if (argc!=3) return 1;
    static const char *const names[]={"panel","fonts","colour","locale"};
    int ok=0;
    for (size_t i=0;i<sizeof names/sizeof *names;i++)
        if (strcmp(argv[1],names[i])==0) ok=1;
    if (!ok || !*argv[2] || strspn(argv[2],"0123456789")!=strlen(argv[2])) return 1;
    unsigned long delay=strtoul(argv[2],NULL,10);
    if (delay>10000) return 1;
    return announce(argv[1],delay);
}
