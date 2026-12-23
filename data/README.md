# Data files

`breached-passwords.txt.gz` is the offline breached-password screen of decision D-08. It is built by
`npm run password-screen:build` from `Passwords/Common-Credentials/xato-net-10-million-passwords.txt` in
[SecLists](https://github.com/danielmiessler/SecLists) (MIT licence, Daniel Miessler and contributors) at commit
`3075205c4515516f99ce22eddb2271a2ff4dd609`. It keeps the entries of 15 to 128 code points in source order, with
case-insensitive duplicates removed. `breached-passwords.sha256` records the file's SHA-256; CI runs
`npm run password-screen:build -- --check`.

The application compares new passwords case-insensitively against this list in memory. No password leaves the server.
