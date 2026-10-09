// Decode a terminal waitpid status. A signal is never successful completion.
func mcpChildExitCode(_ status: Int32) -> Int32 {
    let signal = status & 0x7f
    if signal == 0 { return (status >> 8) & 0xff }
    if signal == 0x7f { return 78 }
    return 128 + signal
}
