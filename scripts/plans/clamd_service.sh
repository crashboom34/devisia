#!/bin/sh
# Manual operator commands on a Linux host with Podman. No service is installed.
set -eu
umask 077

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
state=${DEVIZIA_CLAMD_STATE:-"$HOME/.local/state/devizia-clamd"}
name=${DEVIZIA_CLAMD_CONTAINER:-devizia-clamd}
image=${DEVIZIA_CLAMD_IMAGE:-}
signatures="$state/signatures"
staging="$state/staging"
socket_dir="$state/run"

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

case "$state" in /*) ;; *) fail 'Use an absolute DEVIZIA_CLAMD_STATE path.' ;; esac
case "$state" in *:*|*,*) fail 'Use a state path without commas or colons.' ;; esac
case "$name" in ''|-*|*[!a-zA-Z0-9_.-]*) fail 'Invalid container name.' ;; esac

health() {
    python3 "$script_dir/clamd_scanner.py" --health "$socket_dir/clamd.sock"
}

managed_container() {
    if podman container exists "$name"; then
        mounted_socket=$(podman inspect --format '{{range .Mounts}}{{if eq .Destination "/clamd-run"}}{{.Source}}{{end}}{{end}}' "$name")
        [ "$mounted_socket" = "$socket_dir" ] || fail 'Container name belongs to a different scanner state.'
    else
        [ "$?" -eq 1 ] || fail 'Podman is unavailable. Check the Linux environment and Podman storage.'
        return 1
    fi
}

case "${1:-}" in
    health) health; exit ;;
    status) managed_container || fail 'ClamAV is stopped. Run start.'; health; exit ;;
    errors)
        if managed_container; then
            podman logs --tail 30 -- "$name"
        else
            printf '%s\n' 'No live ClamAV container logs.'
        fi
        exit
        ;;
    stop|start|restart|update|seed|seed-daily) ;;
    *) fail 'Usage: clamd_service.sh {seed /trusted/cvd-dir|seed-daily /trusted/daily.cvd|update|start|health|status|stop|restart|errors}' ;;
esac

install -d -m 700 -- "$state" "$signatures" "$staging" "$socket_dir"
exec 9>"$state/operator.lock"
flock -n 9 || fail 'Another ClamAV operator command is active.'

if [ "$1" = stop ]; then
    if managed_container; then
        podman stop -t 10 -- "$name"
    else
        printf '%s\n' 'ClamAV is already stopped.'
    fi
    exit
fi

if [ "$1" = start ] && managed_container; then
    printf '%s\n' 'ClamAV container already exists. Run status to check readiness.'
    exit
fi

printf '%s\n' "$image" | grep -Eq '^([0-9A-Za-z._/:\-]+@)?sha256:[a-f0-9]{64}$' ||
    fail 'Set DEVIZIA_CLAMD_IMAGE to the SHA-256 digest of a local, supported ClamAV image.'
podman image exists "$image" || fail 'The pinned ClamAV image is unavailable to Podman.'

if [ "$(id -u)" -eq 0 ]; then
    engine_user=--user=65532:65532
    chown 65532:65532 "$socket_dir" "$staging"
    chmod 755 "$signatures"
else
    engine_user=--userns=keep-id
fi

run_image() {
    podman run --rm --pull=never "$engine_user" --read-only --cap-drop=ALL \
        --security-opt=no-new-privileges --no-healthcheck --pids-limit=32 --memory=2048m \
        --memory-swap=2048m --cpus=1 --env=TZ=UTC --env=LC_ALL=C \
        --tmpfs=/tmp:rw,noexec,nosuid,nodev,size=128m "$@" 9>&-
}

verify_bundle() {
    bundle=$1
    shift
    for db do
        [ -f "$bundle/$db.cvd" ] && [ ! -L "$bundle/$db.cvd" ] ||
            fail "Missing official $db.cvd."
    done
    run_image --network=none --timeout=240 -v "$bundle:/checked:ro" --entrypoint=/bin/sh "$image" -ec '
        for db do
            info=$(sigtool --info "/checked/$db.cvd")
            printf "%s\n" "$info" | grep -q "^Verification OK\.$"
            printf "%s\n" "$info" | grep -E "^(File|Build time|Version|Signatures):"
        done
    ' sh "$@"
}

case "$1" in
    start|restart)
        [ "$(find "$signatures" -mindepth 1 -maxdepth 1 | wc -l)" -eq 3 ] ||
            fail 'Seed the three official signatures before starting ClamAV.'
        verify_bundle "$signatures" main daily bytecode
        if [ "$1" = restart ] && managed_container; then
            podman stop -t 10 -- "$name"
        fi
        run_image --detach --name "$name" --network=none \
            -v "$socket_dir:/clamd-run:rw" -v "$signatures:/signatures:ro" \
            -v "$script_dir/clamd.conf:/clamd.conf:ro" --entrypoint=clamd "$image" \
            --config-file=/clamd.conf
        ;;
    seed|seed-daily|update)
        if [ "$1" = seed-daily ]; then
            [ "$#" -eq 2 ] || fail 'Provide an official daily CVD file.'
            [ -f "$2" ] && [ ! -L "$2" ] || fail 'The daily CVD must be a regular file.'
            [ -f "$signatures/main.cvd" ] && [ -f "$signatures/bytecode.cvd" ] ||
                fail 'Seed the whole official signature bundle first.'
            install -m 644 -- "$2" "$staging/daily.cvd"
            set -- daily
        elif [ "$1" = seed ]; then
            [ "$#" -eq 2 ] || fail 'Provide the directory of official CVD files.'
            source=$(CDPATH= cd -- "$2" && pwd)
            for db in main daily bytecode; do
                [ -f "$source/$db.cvd" ] && [ ! -L "$source/$db.cvd" ] ||
                    fail "Missing regular $db.cvd seed."
                if ! cmp -s -- "$source/$db.cvd" "$staging/$db.cvd"; then
                    install -m 644 -- "$source/$db.cvd" "$staging/$db.cvd"
                fi
            done
            set -- main bytecode daily
        else
            run_image --timeout=240 -v "$staging:/staging:rw" \
                -v "$script_dir/freshclam.conf:/freshclam.conf:ro" --entrypoint=freshclam "$image" \
                --config-file=/freshclam.conf --stdout
            set -- main bytecode daily
        fi
        verify_bundle "$staging" "$@"
        changed=no
        for db do
            if ! cmp -s -- "$staging/$db.cvd" "$signatures/$db.cvd"; then
                pending=$(mktemp "$state/$db.XXXXXX")
                install -m 644 -- "$staging/$db.cvd" "$pending"
                mv -f -- "$pending" "$signatures/$db.cvd"
                changed=yes
            fi
        done
        if [ "$changed" = yes ] && managed_container &&
            [ "$(podman inspect --format '{{.State.Running}}' "$name")" = true ]; then
            podman kill --signal=USR2 -- "$name"
            printf '%s\n' 'Reload requested. Check health and confirm the new daily version after reload.'
        fi
        ;;
esac
