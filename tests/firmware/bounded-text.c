#include <assert.h>
#include "../../firmware/shared/bounded_text.h"
int main(void) {
    assert(!octo_bounded_text(NULL, 4));
    assert(!octo_bounded_text("", 4));
    assert(!octo_bounded_text("a", 0));
    assert(octo_bounded_text("a", 4000));
    assert(octo_bounded_text("abcd", 4));
    assert(!octo_bounded_text("abcde", 4));
    const char unterminated[] = {'a', 'b', 'c', 'd', 'e'};
    assert(!octo_bounded_text(unterminated, 4));
    return 0;
}
