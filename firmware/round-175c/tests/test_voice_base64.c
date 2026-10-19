#include "mini_voice_codec.h"
#include <assert.h>
#include <string.h>
int main(void) {
    uint8_t pcm[1024],decoded[1024];
    for(size_t i=0;i<sizeof(pcm);++i)pcm[i]=(uint8_t)i;
    struct {char output[1369];unsigned char guard[16];} buffer;
    memset(&buffer,0xA5,sizeof(buffer));
    size_t length=0,bytes=0;
    assert(!mini_voice_encode(pcm,sizeof(pcm),buffer.output,sizeof(buffer.output)-1,&length));
    for(size_t i=0;i<sizeof(buffer.guard);++i)assert(buffer.guard[i]==0xA5);
    for(size_t size=1;size<=sizeof(pcm);++size) {
        assert(mini_voice_encode(pcm,size,buffer.output,sizeof(buffer.output),&length));
        assert(length==4*((size+2)/3) && buffer.output[length]==0);
        assert(mbedtls_base64_decode(decoded,sizeof(decoded),&bytes,(const unsigned char *)buffer.output,length)==0);
        assert(bytes==size && !memcmp(decoded,pcm,size));
    }
    for(size_t i=0;i<sizeof(buffer.guard);++i)assert(buffer.guard[i]==0xA5);
    return 0;
}
