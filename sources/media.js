/** `attach` makes use of the stream and gives back what ends that use. Throws where the browser or the person says no. */
export async function hold(constraints, attach) {
    let turn = 0;
    let stream = null;
    let detach = null;
    /** It is open, or on its way. */
    let isOn = false;
    const stop = () => {
        turn++;
        isOn = false;
        stream?.getTracks().forEach(track => track.stop());
        detach?.();
        stream = detach = null;
    };
    const start = async () => {
        if (isOn || document.hidden)
            return;
        isOn = true;
        const mine = ++turn;
        const got = await navigator.mediaDevices.getUserMedia(constraints).catch(thrown => {
            if (mine === turn)
                isOn = false;
            throw thrown;
        });
        if (mine !== turn)
            return got.getTracks().forEach(track => track.stop());
        stream = got;
        // The person may have answered late, and looks at something else by now.
        if (document.hidden)
            return stop();
        got.getTracks().forEach(track => { track.onended = stop; });
        let end;
        try {
            end = await attach(got);
        }
        catch (thrown) {
            if (mine === turn)
                stop();
            throw thrown;
        }
        if (mine === turn)
            detach = end;
        else
            end();
    };
    await start();
    return { close: stop, rest: stop, resume: () => void start().catch(() => { }) };
}
