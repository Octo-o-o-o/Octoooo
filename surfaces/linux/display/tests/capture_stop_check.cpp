#include "audio/AlsaCapture.h"
#include "audio/PcmMix.h"
#include <cassert>
#include <chrono>
#include <cstdlib>
#include <fstream>
#include <thread>
#include <cstdio>
int main(int argc,char**argv) {
    assert(argc==2);
    {std::ofstream file(argv[1],std::ios::binary);for(int i=0;i<48000;++i){std::int16_t value=i%32<16?2000:-2000;file.write(reinterpret_cast<const char*>(&value),2);}}
    setenv("ANYVIA_MIC_FILE",argv[1],1);
    anyvia::display::AlsaCapture capture;
    for(int round=0;round<2;++round){
        assert(capture.start());std::this_thread::sleep_for(std::chrono::milliseconds(1100));
        assert(capture.level()>0);
        const auto pcm=capture.stop();
        assert(!capture.running()&&capture.elapsed_ms()==0);
        assert(anyvia::display::duration_ms(pcm.size())>=750);
        assert(!anyvia::display::pcm_silent(pcm.data(),pcm.size()));
        assert(capture.stop().empty());
    }
    std::remove(argv[1]);
    puts("PASS: production capture retains PCM on manual stop; repeat capture and second stop are safe");
}
