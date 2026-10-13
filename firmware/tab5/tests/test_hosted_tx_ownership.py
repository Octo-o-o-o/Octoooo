"""Exercise actual patched TX ownership branches with a host allocator shim."""
from pathlib import Path
import subprocess,tempfile
p=Path(__file__).resolve().parents[1]/'managed_components/espressif__esp_hosted/host/mcu/eh_host_mcu_transport/src/eh_host_bus_sdio.c'
s=p.read_text();start=s.index('\tlen = buf_handle.payload_len;')
body=s[start:s.index('\t\tpayload_header = (struct esp_payload_header *) sendbuf;',start)]
end=s.index('\ndone:',start);cleanup=s[end:s.index('\n}',end)]
shim=r'''
#include <stdint.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#define ESP_LOGE(...) ((void)0)
#define ESP_LOGW(...) ((void)0)
#define MAX_SDIO_BUFFER_SIZE 1536
#define ESP_BLOCK_SIZE 512
#define HOSTED_MEM_ALIGNMENT_64 64
#define EH_HOST_PORT_FREE_PTR_WITH_FUNC(fn,p) do { if ((fn) && (p)) { (fn)(p); (p)=NULL; } } while(0)
/* actual wire header is inserted above */
typedef struct { unsigned payload_len,flags,payload_zcopy; void *payload,*priv_buffer_handle; void (*free_buf_handle)(void*); } handle;
static int freed,fail_alloc;
static void release(void *p){++freed;free(p);}
static void sdio_buffer_free(void*p){release(p);}
static void *eh_host_port_dma_alloc_aligned(size_t n,size_t a){(void)a;return fail_alloc?NULL:malloc(n);}
static void exercise(handle buf_handle){unsigned len=0,flag=0;void *sendbuf=NULL;void (*free_func)(void*)=NULL;int mempool_oom_logged=0;
'''
tail=r'''
}
static void run(unsigned n,int zero,int fail,int expected){freed=0;fail_alloc=fail;void*p=malloc(n?n:1);handle h={n,0,zero,p,p,release};exercise(h);assert(freed==expected);}
int main(void){run(1537,1,0,1);run(1537,0,0,1);run(100,1,0,1);run(100,0,0,2);run(100,0,1,1);}
'''
with tempfile.TemporaryDirectory() as d:
 c=Path(d)/'tx.c';exe=Path(d)/'tx';header=p.parents[4]/'common/eh_common/include/eh_common_header.h'
 c.write_text(shim.replace('/* actual wire header is inserted above */', '#include '+chr(34)+str(header)+chr(34))+body+'\n'+cleanup+tail)
 subprocess.run(['clang','-fsanitize=address,undefined','-g',str(c),'-o',str(exe)],check=True)
 subprocess.run([str(exe)],check=True)
print('PASS actual TX allocation/rejection/cleanup branches: oversized zero-copy and copied frames, normal frames, allocation failure; ASan/UBSan')
