/** Shared within the Host transport adapter; enrollment and recovery consume
 * the same CA port without depending on each other's implementation. */
export interface CertificateIssuer {
  issue(tenant:string,node:string,csr:string,publicKey:string):Promise<{certificate:string;expires_at:number}>;
  issuePublic?(tenant:string,node:string,publicKey:string):Promise<{certificate:string;expires_at:number}>;
}
