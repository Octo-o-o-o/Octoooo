let host=null;
export function installManagedDesktopHost(value) { if(host)throw new Error('Managed desktop host already installed');host=value; }
export function managedDesktopHost() { return host; }
