//! Verification of OpenSSH `ssh-keygen -Y sign` signatures (the SSHSIG format) made with an
//! ed25519 key. Signing needs no tool beyond the ssh-keygen every Mac and Linux box ships:
//!
//! ```text
//! ssh-keygen -Y sign -f ~/.ssh/crok-release -n crok-release SHA256SUMS.txt
//! ```
//!
//! Format (PROTOCOL.sshsig in the OpenSSH sources): the armored blob is `SSHSIG`, a u32
//! version, then SSH strings for the public key, namespace, reserved, hash algorithm and the
//! signature. The signed data is `SSHSIG` followed by the namespace, reserved, hash algorithm
//! and the hash of the message, each as an SSH string.

use anyhow::{Context, Result, bail};
use base64::Engine;
use sha2::Digest;

const MAGIC: &[u8] = b"SSHSIG";
const VERSION: u32 = 1;
const KEY_TYPE: &str = "ssh-ed25519";

/// The ed25519 public keys a signature may come from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrustedKeys {
    keys: Vec<[u8; 32]>,
}

impl TrustedKeys {
    /// Parses `ssh-ed25519 <base64> [comment]` lines, as `ssh-keygen` writes a `.pub` file.
    /// Blank lines and `#` comments are skipped.
    pub fn parse(text: &str) -> Result<Self> {
        let mut keys = Vec::new();
        for (index, line) in text.lines().enumerate() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let mut fields = line.split_whitespace();
            let key_type = fields.next().unwrap_or_default();
            if key_type != KEY_TYPE {
                bail!(
                    "line {}: expected an {KEY_TYPE} key, found {key_type:?}",
                    index + 1
                );
            }
            let encoded = fields
                .next()
                .with_context(|| format!("line {}: missing key data", index + 1))?;
            let blob = base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .with_context(|| format!("line {}: key data is not base64", index + 1))?;
            keys.push(parse_public_key(&blob)?);
        }
        if keys.is_empty() {
            bail!("no trusted release keys");
        }
        Ok(Self { keys })
    }

    pub fn len(&self) -> usize {
        self.keys.len()
    }

    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }

    /// Checks that `armored` is a valid signature over `message`, made in `namespace` by one of
    /// the trusted keys.
    pub fn verify(&self, message: &[u8], armored: &str, namespace: &str) -> Result<()> {
        let blob = decode_armor(armored)?;
        let mut reader = Reader::new(&blob);
        if reader.take(MAGIC.len())? != MAGIC {
            bail!("not an SSH signature");
        }
        let version = reader.u32()?;
        if version != VERSION {
            bail!("unsupported SSH signature version {version}");
        }
        let signer = parse_public_key(reader.string()?)?;
        let signed_namespace = reader.string()?;
        if signed_namespace != namespace.as_bytes() {
            bail!(
                "signature namespace is {:?}, expected {namespace:?}",
                String::from_utf8_lossy(signed_namespace)
            );
        }
        let reserved = reader.string()?;
        let hash_algorithm = reader.string()?;
        let digest: Vec<u8> = match hash_algorithm {
            b"sha256" => sha2::Sha256::digest(message).to_vec(),
            b"sha512" => sha2::Sha512::digest(message).to_vec(),
            other => bail!(
                "unsupported signature hash {:?}",
                String::from_utf8_lossy(other)
            ),
        };
        let signature_blob = reader.string()?;
        let mut inner = Reader::new(signature_blob);
        if inner.string()? != KEY_TYPE.as_bytes() {
            bail!("the signature was not made with an {KEY_TYPE} key");
        }
        let signature = inner.string()?;

        let mut signed = Vec::with_capacity(MAGIC.len() + 4 * 4 + namespace.len() + 64);
        signed.extend_from_slice(MAGIC);
        put_string(&mut signed, namespace.as_bytes());
        put_string(&mut signed, reserved);
        put_string(&mut signed, hash_algorithm);
        put_string(&mut signed, &digest);

        if !self.keys.contains(&signer) {
            bail!("the signature was made with a key crok does not trust");
        }
        for key in &self.keys {
            let public = ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, key);
            if public.verify(&signed, signature).is_ok() {
                return Ok(());
            }
        }
        bail!("the signature does not match the file")
    }
}

fn parse_public_key(blob: &[u8]) -> Result<[u8; 32]> {
    let mut reader = Reader::new(blob);
    let key_type = reader.string()?;
    if key_type != KEY_TYPE.as_bytes() {
        bail!(
            "expected an {KEY_TYPE} key, found {:?}",
            String::from_utf8_lossy(key_type)
        );
    }
    let key = reader.string()?;
    <[u8; 32]>::try_from(key).map_err(|_| anyhow::anyhow!("ed25519 key must be 32 bytes"))
}

fn decode_armor(text: &str) -> Result<Vec<u8>> {
    let mut lines = text.lines().map(str::trim).filter(|line| !line.is_empty());
    if lines.next() != Some("-----BEGIN SSH SIGNATURE-----") {
        bail!("missing the SSH signature header");
    }
    let mut encoded = String::new();
    let mut closed = false;
    for line in lines {
        if line == "-----END SSH SIGNATURE-----" {
            closed = true;
            break;
        }
        encoded.push_str(line);
    }
    if !closed {
        bail!("missing the SSH signature footer");
    }
    base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .context("the SSH signature is not base64")
}

fn put_string(out: &mut Vec<u8>, value: &[u8]) {
    out.extend_from_slice(&(value.len() as u32).to_be_bytes());
    out.extend_from_slice(value);
}

struct Reader<'a> {
    data: &'a [u8],
    position: usize,
}

impl<'a> Reader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, position: 0 }
    }

    fn take(&mut self, length: usize) -> Result<&'a [u8]> {
        let end = self
            .position
            .checked_add(length)
            .filter(|end| *end <= self.data.len())
            .context("truncated SSH signature")?;
        let slice = self
            .data
            .get(self.position..end)
            .context("truncated SSH signature")?;
        self.position = end;
        Ok(slice)
    }

    fn u32(&mut self) -> Result<u32> {
        let bytes = self.take(4)?;
        let array = <[u8; 4]>::try_from(bytes).context("truncated SSH signature")?;
        Ok(u32::from_be_bytes(array))
    }

    fn string(&mut self) -> Result<&'a [u8]> {
        let length = self.u32()? as usize;
        self.take(length)
    }
}

/// Signing the way `ssh-keygen -Y sign` does, with keys made on the spot, for the tests of this crate.
#[cfg(test)]
pub(crate) mod test_keys {
    use base64::Engine;
    use ring::signature::KeyPair;
    use sha2::Digest;

    use super::put_string;

    /// A fresh ed25519 key pair.
    pub fn generate() -> ring::signature::Ed25519KeyPair {
        let rng = ring::rand::SystemRandom::new();
        let pkcs8 = ring::signature::Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        ring::signature::Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap()
    }

    /// The SSH wire form of the public key: `string "ssh-ed25519"`, `string key`.
    pub fn public_blob(key: &ring::signature::Ed25519KeyPair) -> Vec<u8> {
        let mut blob = Vec::new();
        put_string(&mut blob, b"ssh-ed25519");
        put_string(&mut blob, key.public_key().as_ref());
        blob
    }

    /// The key as a `.pub` line.
    pub fn public_line(key: &ring::signature::Ed25519KeyPair) -> String {
        let encoded = base64::engine::general_purpose::STANDARD.encode(public_blob(key));
        format!("ssh-ed25519 {encoded} test key\n")
    }

    /// The unarmored SSHSIG blob over `message`, with every field the caller's to choose.
    pub fn signature_blob(
        key: &ring::signature::Ed25519KeyPair,
        message: &[u8],
        namespace: &str,
        hash: &str,
        version: u32,
    ) -> Vec<u8> {
        let digest = match hash {
            "sha256" => sha2::Sha256::digest(message).to_vec(),
            _ => sha2::Sha512::digest(message).to_vec(),
        };
        let mut signed = Vec::new();
        signed.extend_from_slice(super::MAGIC);
        put_string(&mut signed, namespace.as_bytes());
        put_string(&mut signed, b"");
        put_string(&mut signed, hash.as_bytes());
        put_string(&mut signed, &digest);
        let mut signature = Vec::new();
        put_string(&mut signature, b"ssh-ed25519");
        put_string(&mut signature, key.sign(&signed).as_ref());

        let mut blob = Vec::new();
        blob.extend_from_slice(super::MAGIC);
        blob.extend_from_slice(&version.to_be_bytes());
        put_string(&mut blob, &public_blob(key));
        put_string(&mut blob, namespace.as_bytes());
        put_string(&mut blob, b"");
        put_string(&mut blob, hash.as_bytes());
        put_string(&mut blob, &signature);
        blob
    }

    /// `blob` armored as `ssh-keygen` writes it: 70 base64 characters a line.
    pub fn armor(blob: &[u8]) -> String {
        let encoded = base64::engine::general_purpose::STANDARD.encode(blob);
        let mut out = String::from("-----BEGIN SSH SIGNATURE-----\n");
        for line in encoded.as_bytes().chunks(70) {
            out.push_str(std::str::from_utf8(line).unwrap());
            out.push('\n');
        }
        out.push_str("-----END SSH SIGNATURE-----\n");
        out
    }

    /// `ssh-keygen -Y sign -n <namespace>` over `message`.
    pub fn sign(key: &ring::signature::Ed25519KeyPair, message: &[u8], namespace: &str) -> String {
        armor(&signature_blob(key, message, namespace, "sha512", 1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Made with `ssh-keygen -t ed25519` and `ssh-keygen -Y sign -n crok-release` over MESSAGE.
    const PUBLIC: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHdYcXCAbHweL/4FvcVjZ7SI+3zHIKBw9MKltrZQn7Et crok release test\n";
    const MESSAGE: &[u8] = b"abc  file.dmg\n";
    const SIGNATURE: &str = "-----BEGIN SSH SIGNATURE-----
U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgd1hxcIBsfB4v/gW9xWNntIj7fM
cgoHD0wqW2tlCfsS0AAAAMY3Jvay1yZWxlYXNlAAAAAAAAAAZzaGE1MTIAAABTAAAAC3Nz
aC1lZDI1NTE5AAAAQKUN/JupMrWKcXejat8Yjsmri65W/q6I+90IAjP2v383z1bN+yuNdE
YYwiBSa9FEacYwZYexifjKy4X2Md7OywI=
-----END SSH SIGNATURE-----
";

    #[test]
    fn verifies_a_real_ssh_keygen_signature() {
        let keys = TrustedKeys::parse(PUBLIC).unwrap();
        assert_eq!(keys.len(), 1);
        keys.verify(MESSAGE, SIGNATURE, "crok-release").unwrap();
    }

    #[test]
    fn rejects_a_changed_message() {
        let keys = TrustedKeys::parse(PUBLIC).unwrap();
        let error = keys
            .verify(b"abd  file.dmg\n", SIGNATURE, "crok-release")
            .unwrap_err();
        assert!(error.to_string().contains("does not match"), "{error}");
    }

    #[test]
    fn rejects_another_namespace() {
        let keys = TrustedKeys::parse(PUBLIC).unwrap();
        let error = keys.verify(MESSAGE, SIGNATURE, "file").unwrap_err();
        assert!(error.to_string().contains("namespace"), "{error}");
    }

    #[test]
    fn rejects_an_untrusted_signer() {
        let other =
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n";
        let keys = TrustedKeys::parse(other).unwrap();
        let error = keys.verify(MESSAGE, SIGNATURE, "crok-release").unwrap_err();
        assert!(error.to_string().contains("does not trust"), "{error}");
    }

    #[test]
    fn rejects_a_damaged_signature() {
        let keys = TrustedKeys::parse(PUBLIC).unwrap();
        let damaged = SIGNATURE.replace("QKUN", "QKUM");
        assert!(keys.verify(MESSAGE, &damaged, "crok-release").is_err());
        assert!(keys.verify(MESSAGE, "garbage", "crok-release").is_err());
    }

    #[test]
    fn key_file_parsing() {
        let text = format!("# comment\n\n{PUBLIC}{PUBLIC}");
        assert_eq!(TrustedKeys::parse(&text).unwrap().len(), 2);
        assert!(TrustedKeys::parse("ssh-rsa AAAA x\n").is_err());
        assert!(TrustedKeys::parse("\n").is_err());
    }

    use super::test_keys;

    /// A signature made the way `ssh-keygen` makes one, by a key made here, checks out; with SHA-256 too, which
    /// `ssh-keygen` can be told to use.
    #[test]
    fn a_fresh_key_signs_and_verifies_with_either_hash() {
        let key = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&key)).unwrap();
        let message = b"0123  crok.tar.gz\n";
        keys.verify(
            message,
            &test_keys::sign(&key, message, "crok-release"),
            "crok-release",
        )
        .unwrap();
        let sha256 = test_keys::armor(&test_keys::signature_blob(
            &key,
            message,
            "crok-release",
            "sha256",
            1,
        ));
        keys.verify(message, &sha256, "crok-release").unwrap();
    }

    /// Rotation: with two trusted keys, a manifest signed by either is accepted.
    #[test]
    fn any_trusted_key_may_sign() {
        let old = test_keys::generate();
        let new = test_keys::generate();
        let text = format!(
            "{}{}",
            test_keys::public_line(&old),
            test_keys::public_line(&new)
        );
        let keys = TrustedKeys::parse(&text).unwrap();
        assert_eq!(keys.len(), 2);
        for key in [&old, &new] {
            keys.verify(
                b"m",
                &test_keys::sign(key, b"m", "crok-release"),
                "crok-release",
            )
            .unwrap();
        }
        let stranger = test_keys::generate();
        let error = keys
            .verify(
                b"m",
                &test_keys::sign(&stranger, b"m", "crok-release"),
                "crok-release",
            )
            .unwrap_err();
        assert!(error.to_string().contains("does not trust"), "{error}");
    }

    /// A signature that names a trusted key but was made by another one is caught by the signature check, not
    /// only by the signer lookup.
    #[test]
    fn a_signer_field_naming_a_trusted_key_does_not_vouch_for_the_signature() {
        let trusted = test_keys::generate();
        let forger = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&trusted)).unwrap();
        let mut blob = test_keys::signature_blob(&forger, b"m", "crok-release", "sha512", 1);
        // The public key sits right after the magic and version; swap in the trusted one (same length).
        let forger_blob = test_keys::public_blob(&forger);
        let trusted_blob = test_keys::public_blob(&trusted);
        let at = blob
            .windows(forger_blob.len())
            .position(|window| window == forger_blob.as_slice())
            .unwrap();
        blob[at..at + trusted_blob.len()].copy_from_slice(&trusted_blob);
        let error = keys
            .verify(b"m", &test_keys::armor(&blob), "crok-release")
            .unwrap_err();
        assert!(error.to_string().contains("does not match"), "{error}");
    }

    #[test]
    fn unsupported_versions_and_hashes_are_refused() {
        let key = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&key)).unwrap();
        let v2 = test_keys::armor(&test_keys::signature_blob(
            &key,
            b"m",
            "crok-release",
            "sha512",
            2,
        ));
        let error = keys.verify(b"m", &v2, "crok-release").unwrap_err();
        assert!(error.to_string().contains("version 2"), "{error}");
        let md5 = test_keys::armor(&test_keys::signature_blob(
            &key,
            b"m",
            "crok-release",
            "md5",
            1,
        ));
        let error = keys.verify(b"m", &md5, "crok-release").unwrap_err();
        assert!(
            error.to_string().contains("unsupported signature hash"),
            "{error}"
        );
    }

    #[test]
    fn armor_and_blob_damage_is_reported() {
        let key = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&key)).unwrap();
        let good = test_keys::sign(&key, b"m", "crok-release");

        let no_footer = good.replace("-----END SSH SIGNATURE-----", "");
        let error = keys.verify(b"m", &no_footer, "crok-release").unwrap_err();
        assert!(error.to_string().contains("footer"), "{error}");

        let no_header = good.replace("-----BEGIN SSH SIGNATURE-----", "");
        let error = keys.verify(b"m", &no_header, "crok-release").unwrap_err();
        assert!(error.to_string().contains("header"), "{error}");

        let not_base64 = "-----BEGIN SSH SIGNATURE-----\n!!!!\n-----END SSH SIGNATURE-----\n";
        let error = keys.verify(b"m", not_base64, "crok-release").unwrap_err();
        assert!(error.to_string().contains("base64"), "{error}");

        let blob = test_keys::signature_blob(&key, b"m", "crok-release", "sha512", 1);
        let truncated = test_keys::armor(&blob[..blob.len() - 10]);
        let error = keys.verify(b"m", &truncated, "crok-release").unwrap_err();
        assert!(error.to_string().contains("truncated"), "{error}");

        let mut wrong_magic = blob.clone();
        wrong_magic[0] = b'X';
        let error = keys
            .verify(b"m", &test_keys::armor(&wrong_magic), "crok-release")
            .unwrap_err();
        assert!(
            error.to_string().contains("not an SSH signature"),
            "{error}"
        );

        // Blank lines and indentation around the armor are tolerated, as `ssh-keygen` output pasted by hand has.
        let padded = format!("\n\n{}", good.replace('\n', "\n  "));
        keys.verify(b"m", &padded, "crok-release").unwrap();
    }

    /// The signature itself must be an ed25519 one, whatever the signer field says.
    #[test]
    fn a_signature_of_another_key_type_is_refused() {
        let key = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&key)).unwrap();
        let blob = test_keys::signature_blob(&key, b"m", "crok-release", "sha512", 1);
        // The inner signature's type string is the last "ssh-ed25519" in the blob.
        let at = blob
            .windows(11)
            .rposition(|window| window == b"ssh-ed25519")
            .unwrap();
        let mut other = blob.clone();
        other[at..at + 11].copy_from_slice(b"ssh-rsa-xyz");
        let error = keys
            .verify(b"m", &test_keys::armor(&other), "crok-release")
            .unwrap_err();
        assert!(error.to_string().contains("was not made with"), "{error}");
    }

    #[test]
    fn key_file_errors_name_the_line() {
        let error = TrustedKeys::parse("# keys\nssh-ed25519\n").unwrap_err();
        assert!(
            error.to_string().contains("line 2: missing key data"),
            "{error}"
        );
        let error = TrustedKeys::parse("ssh-ed25519 %%%%\n").unwrap_err();
        assert!(
            error.to_string().contains("line 1: key data is not base64"),
            "{error}"
        );

        // Well-formed base64 whose blob is not an ed25519 key of 32 bytes.
        let mut short = Vec::new();
        put_string(&mut short, b"ssh-ed25519");
        put_string(&mut short, &[7u8; 31]);
        let line = format!(
            "ssh-ed25519 {}\n",
            base64::engine::general_purpose::STANDARD.encode(&short)
        );
        let error = TrustedKeys::parse(&line).unwrap_err();
        assert!(error.to_string().contains("32 bytes"), "{error}");

        let mut rsa = Vec::new();
        put_string(&mut rsa, b"ssh-rsa");
        put_string(&mut rsa, &[7u8; 32]);
        let line = format!(
            "ssh-ed25519 {}\n",
            base64::engine::general_purpose::STANDARD.encode(&rsa)
        );
        let error = TrustedKeys::parse(&line).unwrap_err();
        assert!(error.to_string().contains("ssh-rsa"), "{error}");
    }

    #[test]
    fn the_shipped_key_is_one_ed25519_key() {
        let keys = TrustedKeys::parse(crate::TRUSTED_KEYS).unwrap();
        assert_eq!(keys.len(), 1);
        assert!(!keys.is_empty());
        // It is not the key of the test fixtures above.
        let fixture = TrustedKeys::parse(PUBLIC).unwrap();
        assert_ne!(keys, fixture);
        assert!(keys.verify(MESSAGE, SIGNATURE, "crok-release").is_err());
    }
}
