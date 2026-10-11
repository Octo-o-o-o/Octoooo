# Restricted avatar decoder

macOS imports use a local Docker image with a Linux cgroup memory limit. No image is downloaded by the gateway and there is no in-process or RSS-only fallback. Docker must be running. Build once:

```sh
python3 scripts/docker/build.py avatar-decoder --tag anyvia-avatar-decoder:1
```

`ANYVIA_AVATAR_DECODER_IMAGE` may select another locally installed trusted Node.js 22+ image. The launcher resolves it to a local image ID before running and uses `--pull=never`. The image receives only the staged decoder source and input pack, not the workspace, credentials, or Docker socket. Limits: 256 MiB total memory, no swap beyond that limit, one CPU, 16 processes, read-only root, no network, non-root user, no capabilities, eight-second deadline. A missing image/runtime fails closed with a configuration error.

Linux uses bubblewrap + prlimit (1 GiB address-space ceiling, 64 MiB V8 heap), filesystem permissions, no network, and a two-second deadline. Hosts denying unprivileged namespaces must explicitly provision a suitable worker environment; the gateway does not change host policy.

Changing this image does not install a local TTS model. TTS endpoints remain user-configured.
