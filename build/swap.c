#include <stdio.h>

// Node's rename cannot exchange two non-empty directories. Leave both bundles intact even
// if the Mac loses power. A volume that cannot do the exchange must leave the app in place.
int main(int argc, char **argv) {
    if (argc != 3 || argv[1][0] != '/' || argv[2][0] != '/') return 1;
    return renamex_np(argv[1], argv[2], RENAME_SWAP | RENAME_NOFOLLOW_ANY) != 0;
}
