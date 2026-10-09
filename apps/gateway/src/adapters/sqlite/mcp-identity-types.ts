import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
export interface McpIdentityConfiguration {issuer:string;resource:string;ownerApplication:string;allowLoopbackDevelopment?:boolean;allowedOrigins?:string[]}
export interface McpInstallationInput {label:string;providerId:string;redirectUris:string[];clientType:"public"|"confidential"}
export interface McpInstallation extends McpInstallationInput {id:string;clientId:string;revision:number;ownerId:string;nodeId:string;state:"active"|"revoked";providerEvidence:"owner_registered_unverified";createdAt:number;clientSecretHash:string|null}
export interface McpAuthorization {id:string;installationId:string;installationRevision:number;clientId:string;redirectUri:string;resource:string;scope:"data:read";state:string;codeChallenge:string;oauthState:string;expiresAt:number;expected:PersonalWriteBoundary;revision:number;codeHash:string|null;familyId:string|null;ownerId:string;credentialDigest:string}
export interface McpFamily {id:string;installationId:string;installationRevision:number;clientId:string;principalId:string;ownerId:string;nodeId:string;issuer:string;resource:string;audience:string;scope:"data:read";expected:PersonalWriteBoundary;expiresAt:number;revision:number;state:"active"|"revoked";credentialDigest:string}
export interface McpToken {id:string;tokenHash:string;familyId:string;kind:"access"|"refresh";state:"active"|"used"|"revoked";expiresAt:number;revision:number}
export interface McpTokenResponse {access_token:string;token_type:"Bearer";expires_in:number;refresh_token:string;scope:"data:read"}
