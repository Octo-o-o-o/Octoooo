/** Native runtimes receive only an explicit private home and executable path.
 * Vendor authentication is owned by model-broker, never by an adapter callback. */
export function minimalRuntimeEnvironment(runtimeHome: string, executableDirectory: string): NodeJS.ProcessEnv { return { HOME: runtimeHome, USERPROFILE: runtimeHome, PATH: executableDirectory, LANG: "C.UTF-8", NO_PROXY: "localhost,127.0.0.1" }; }
