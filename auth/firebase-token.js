const {jwtVerify, importX509} = require("jose");

require('dotenv').config({
    path: require('path').join(__dirname, '.env')
});

const PROJECT_ID = process.env.PROJECT_ID;

const CERT_URL =
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

const ISSUER = `https://securetoken.google.com/${PROJECT_ID}`;

let cachedCerts = null;
let cacheExpiry = 0;

async function getCertificates() {
    if (cachedCerts && Date.now() < cacheExpiry) {
        return cachedCerts;
    }

    const response = await fetch(CERT_URL);

    if (!response.ok) {
        throw new Error("Unable to retrieve Firebase certificates");
    }

    const certs = await response.json();
    const cacheControl = response.headers.get("cache-control") || "";
    const maxAge = cacheControl.match(/max-age=(\d+)/);
    const ttl = maxAge
        ? Number(maxAge[1]) * 1000
        : 60 * 60 * 1000;
    
    cachedCerts = certs;
    cacheExpiry = Date.now() + ttl;
    return cachedCerts;
}

async function verifyFirebaseToken(token) {
    const { payload, protectedHeader } = await jwtVerify (
        token, async(header) => {
            if (header.alg !== "RS256" || !header.kid) {
                throw new Error("Invalid token header");
            }

            const certs = await getCertificates();

            const certificate = certs[header.kid];

            if (!certificate) {
                throw new Error("Unknown signing key");
            }

            return importX509(certificate, "RS256");
        },
        {
            algorithms: ["RS256"],
            issuer: ISSUER,
            audience: PROJECT_ID
        }
    );

    if (
        typeof payload.sub !== "string" ||
        payload.sub.length === 0 ||
        typeof payload.auth_time !== "number" ||
        payload.auth_time > Math.floor(Date.now() / 1000)
    ) {
        throw new Error("Invalid Firebase token claims");
    }

    return payload;
}

module.exports = {
    verifyFirebaseToken
};
