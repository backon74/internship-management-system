// Creates a private certificate authority and a server certificate for localhost (used for TLS).
// Written in JavaScript (node-forge) so it works the same on every computer, whatever openssl version it has.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const forge = require('node-forge');
const { CERTS } = require('./cluster');

const DAYS = 398; // macOS rejects server certificates that are valid for too long

function keyPair() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const key = forge.pki.privateKeyFromPem(privateKey);
  return { pem: privateKey, privateKey: key, publicKey: forge.pki.setRsaPublicKey(key.n, key.e) };
}

function certificate({ subject, issuer, publicKey, signKey, extensions }) {
  const cert = forge.pki.createCertificate();
  cert.publicKey = publicKey;
  cert.serialNumber = `00${crypto.randomBytes(15).toString('hex')}`;
  cert.validity.notBefore = new Date(Date.now() - 864e5);
  cert.validity.notAfter = new Date(Date.now() + DAYS * 864e5);
  const name = (cn) => [{ name: 'commonName', value: cn }, { name: 'organizationName', value: 'COSC 412 Internship Management System' }];
  cert.setSubject(name(subject));
  cert.setIssuer(name(issuer));
  cert.setExtensions(extensions);
  cert.sign(signKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(cert).replace(/\r/g, '');
}

function valid() {
  try {
    const cert = new crypto.X509Certificate(fs.readFileSync(path.join(CERTS, 'server.crt')));
    return fs.existsSync(path.join(CERTS, 'ca.pem')) && fs.existsSync(path.join(CERTS, 'server.pem')) && new Date(cert.validTo) > new Date(Date.now() + 7 * 864e5);
  } catch { return false; }
}

function ensureCerts() {
  if (valid()) return false;
  fs.mkdirSync(CERTS, { recursive: true });
  const CA = 'IMS Local Development CA';
  const ca = keyPair();
  const caCert = certificate({ subject: CA, issuer: CA, publicKey: ca.publicKey, signKey: ca.privateKey, extensions: [
    { name: 'basicConstraints', cA: true, critical: true }, { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true }, { name: 'subjectKeyIdentifier' }
  ] });
  const server = keyPair();
  const serverCert = certificate({ subject: 'localhost', issuer: CA, publicKey: server.publicKey, signKey: ca.privateKey, extensions: [
    { name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
    { name: 'extKeyUsage', serverAuth: true, clientAuth: true }, // clientAuth: replica set members also connect to each other
    { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }] }
  ] });
  const write = (f, text, mode) => { const p = path.join(CERTS, f); fs.rmSync(p, { force: true }); fs.writeFileSync(p, text, { mode }); };
  write('ca.pem', caCert, 0o644);
  write('server.crt', serverCert, 0o644);
  write('server.key', server.pem, 0o600);
  write('server.pem', serverCert + server.pem, 0o600); // mongod wants the certificate and key in one file
  return true; // the CA's private key is deliberately not saved: nobody can sign more certificates with it
}

module.exports = { ensureCerts };
