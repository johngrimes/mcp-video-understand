/**
 * Access-token verification for `/mcp`, as an OAuth resource server for the authorization server
 * (Signet). This server issues no tokens.
 *
 * An access token is a JWT the authorization server signed for this resource: it is verified
 * against the issuer's published keys (signature, issuer, audience = the MCP resource URL, expiry),
 * and must carry a subject. Scope enforcement happens in the SDK's bearer gate (see `server.ts`).
 */
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from "@modelcontextprotocol/server";
import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";

/** The scope an access token needs to use `/mcp`. */
export const MCP_SCOPE = "video";

/** Asymmetric JWS algorithms only: `none` and HMAC are never accepted. */
const ALGORITHMS = ["ES256", "ES384", "ES512", "RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "EdDSA"];

/**
 * jose errors that mean the authorization server's keys could not be loaded, rather than that the
 * token is bad. These must not become a 401: the client would discard a valid token and re-run
 * the sign-in for an outage it cannot fix.
 */
const KEY_SET_UNAVAILABLE = ["ERR_JWKS_TIMEOUT", "ERR_JWKS_INVALID", "ERR_JOSE_GENERIC"];

export interface AccessTokenVerifierOptions {
	/** The exact expected `iss`. */
	issuer: string;
	/** The MCP resource URL, which must appear in `aud`. */
	audience: string;
	/** The issuer's verification keys, e.g. `createRemoteJWKSet(new URL(`${issuer}/jwks`))`. */
	keys: JWTVerifyGetKey;
}

/** Create a verifier for the SDK's bearer gate. */
export function createAccessTokenVerifier(options: AccessTokenVerifierOptions): OAuthTokenVerifier {
	const resource = new URL(options.audience);
	return {
		async verifyAccessToken(token: string): Promise<AuthInfo> {
			let payload;
			try {
				({ payload } = await jwtVerify(token, options.keys, {
					issuer: options.issuer,
					audience: options.audience,
					algorithms: ALGORITHMS,
					requiredClaims: ["exp", "sub"],
				}));
			} catch (error) {
				if (error instanceof errors.JOSEError && !KEY_SET_UNAVAILABLE.includes(error.code)) {
					throw new OAuthError(OAuthErrorCode.InvalidToken, `Invalid access token: ${error.message}`);
				}
				throw error;
			}
			if (typeof payload.sub !== "string" || payload.sub === "") {
				throw new OAuthError(OAuthErrorCode.InvalidToken, "The access token has no subject");
			}
			const clientId = payload.client_id ?? payload.azp;
			return {
				token,
				clientId: typeof clientId === "string" ? clientId : "",
				scopes: typeof payload.scope === "string" ? payload.scope.split(" ").filter(Boolean) : [],
				expiresAt: payload.exp,
				// jwtVerify checked that `aud` contains the audience.
				resource,
				extra: { subject: payload.sub },
			};
		},
	};
}
