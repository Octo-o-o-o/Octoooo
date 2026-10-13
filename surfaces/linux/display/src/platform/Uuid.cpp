#include "platform/Uuid.h"

#include <cstdio>
#include <random>

namespace anyvia::display {

std::string make_uuid() {
    std::random_device rd;
    std::uniform_int_distribution<int> dist(0, 255);
    unsigned char bytes[16];
    for (auto& byte : bytes) byte = static_cast<unsigned char>(dist(rd));
    bytes[6] = static_cast<unsigned char>((bytes[6] & 0x0f) | 0x40);
    bytes[8] = static_cast<unsigned char>((bytes[8] & 0x3f) | 0x80);
    char out[37];
    std::snprintf(
        out,
        sizeof(out),
        "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]);
    return out;
}

}  // namespace anyvia::display
