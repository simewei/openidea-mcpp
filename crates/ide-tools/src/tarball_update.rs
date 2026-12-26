//! In-place updates of the Linux unpacked `.tar.gz` distribution (`openidea-mcpp/`).

use flate2::read::GzDecoder;
use ide_core::{IdeError, IdeResult};
use std::fs;
use std::io::Cursor;
use std::path::{Component, Path, PathBuf};
use tar::{Archive, EntryType};

const ARCHIVE_ROOT: &str = "openidea-mcpp";

/// Replaces the executable and companion directories beside `exe` using `bytes`,
/// which must already have passed the updater's signature verification.
/// Unrelated files in the install directory are kept.
pub fn install(exe: &Path, bytes: &[u8]) -> IdeResult<()> {
    let dir = exe.parent().ok_or_else(|| IdeError::invalid("executable has no parent directory"))?;
    let exe_name = exe.file_name().ok_or_else(|| IdeError::invalid("executable has no file name"))?;
    let staging = tempfile::Builder::new().prefix(".openidea-update-").tempdir_in(dir)?;
    let extracted = staging.path().join("new");
    let backups = staging.path().join("old");
    fs::create_dir_all(&extracted)?;
    fs::create_dir_all(&backups)?;

    unpack(bytes, &extracted)?;
    let new_exe = extracted.join("openidea");
    if !new_exe.is_file() {
        return Err(IdeError::invalid("tarball update is missing openidea"));
    }
    #[cfg(unix)]
    ensure_executable(&new_exe)?;

    let mut items: Vec<(PathBuf, PathBuf)> = Vec::new();
    for entry in fs::read_dir(&extracted)? {
        let entry = entry?;
        let name = entry.file_name();
        let target = if name == "openidea" { dir.join(exe_name) } else { dir.join(&name) };
        items.push((entry.path(), target));
    }
    // Replace the executable first, then companion directories (`mcpp`, `share`).
    items.sort_by_key(|(src, _)| src.file_name() != Some(std::ffi::OsStr::new("openidea")));

    let mut replaced: Vec<(PathBuf, Option<PathBuf>)> = Vec::new();
    for (idx, (source, target)) in items.into_iter().enumerate() {
        let backup = backups.join(format!("entry-{idx}"));
        match swap_entry(&source, &target, &backup) {
            Ok(saved) => replaced.push((target, saved)),
            Err(error) => {
                for (target, saved) in replaced.into_iter().rev() {
                    let _ = remove_path(&target);
                    if let Some(saved) = saved {
                        fs::rename(&saved, &target).map_err(|restore| {
                            IdeError::internal(format!(
                                "{error}; restore {} from {}: {restore}",
                                target.display(),
                                saved.display()
                            ))
                        })?;
                    }
                }
                return Err(error);
            }
        }
    }
    Ok(())
}

fn unpack(bytes: &[u8], dest: &Path) -> IdeResult<()> {
    let invalid = |error| IdeError::invalid(format!("tarball update archive: {error}"));
    let mut archive = Archive::new(GzDecoder::new(Cursor::new(bytes)));
    let entries = archive.entries().map_err(invalid)?;
    let mut count = 0usize;
    for entry in entries {
        let mut entry = entry.map_err(invalid)?;
        let raw_path = entry.path().map_err(invalid)?;
        let Some(rel) = strip_archive_root(&raw_path)? else {
            continue;
        };
        let target = dest.join(&rel);
        match entry.header().entry_type() {
            EntryType::Directory => {
                fs::create_dir_all(&target)?;
            }
            EntryType::Regular => {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                entry.unpack(&target).map_err(invalid)?;
                count += 1;
            }
            #[cfg(unix)]
            EntryType::Symlink => {
                let link_target = entry
                    .link_name()
                    .map_err(invalid)?
                    .ok_or_else(|| IdeError::invalid("tarball update symlink has no target"))?;
                validate_relative_symlink(&rel, &link_target)?;
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                std::os::unix::fs::symlink(link_target.as_ref(), &target)?;
                count += 1;
            }
            other => {
                return Err(IdeError::invalid(format!(
                    "unsupported entry type {other:?} in tarball update: {}",
                    raw_path.display()
                )));
            }
        }
    }
    if count == 0 {
        return Err(IdeError::invalid("tarball update archive is empty"));
    }
    Ok(())
}

fn strip_archive_root(raw: &Path) -> IdeResult<Option<PathBuf>> {
    let mut components = raw.components();
    let first = match components.next() {
        Some(Component::Normal(name)) if name == ARCHIVE_ROOT => name,
        _ => {
            return Err(IdeError::invalid(format!("tarball update entry outside {ARCHIVE_ROOT}/: {}", raw.display())));
        }
    };
    let _ = first;
    let mut rel = PathBuf::new();
    for component in components {
        match component {
            Component::Normal(part) => rel.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(IdeError::invalid(format!("unsafe tarball update path: {}", raw.display())));
            }
        }
    }
    if rel.as_os_str().is_empty() { Ok(None) } else { Ok(Some(rel)) }
}

#[cfg(unix)]
fn validate_relative_symlink(entry_rel: &Path, target: &Path) -> IdeResult<()> {
    if target.is_absolute() {
        return Err(IdeError::invalid(format!("absolute symlink in tarball update: {}", target.display())));
    }
    let mut depth = entry_rel.parent().map_or(0usize, |p| p.components().count());
    for component in target.components() {
        match component {
            Component::Normal(_) => depth += 1,
            Component::CurDir => {}
            Component::ParentDir => {
                depth = depth
                    .checked_sub(1)
                    .ok_or_else(|| IdeError::invalid(format!("symlink escapes tarball root: {}", target.display())))?;
            }
            Component::RootDir | Component::Prefix(_) => {
                return Err(IdeError::invalid(format!("unsafe symlink in tarball update: {}", target.display())));
            }
        }
    }
    Ok(())
}

#[cfg(unix)]
fn ensure_executable(path: &Path) -> IdeResult<()> {
    use std::os::unix::fs::PermissionsExt;
    let mut perms = fs::metadata(path)?.permissions();
    if perms.mode() & 0o111 == 0 {
        perms.set_mode(perms.mode() | 0o755);
        fs::set_permissions(path, perms)?;
    }
    Ok(())
}

fn swap_entry(source: &Path, target: &Path, backup: &Path) -> IdeResult<Option<PathBuf>> {
    let saved = if fs::symlink_metadata(target).is_ok() {
        fs::rename(target, backup)?;
        Some(backup.to_path_buf())
    } else {
        None
    };
    if let Err(error) = fs::rename(source, target) {
        if let Some(saved) = &saved {
            fs::rename(saved, target).map_err(|restore| {
                IdeError::internal(format!("{error}; restore {} from {}: {restore}", target.display(), saved.display()))
            })?;
        }
        return Err(error.into());
    }
    Ok(saved)
}

fn remove_path(path: &Path) -> std::io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::Compression;
    use flate2::write::GzEncoder;

    fn make_tarball(files: &[(&str, &[u8], u32)]) -> Vec<u8> {
        let encoder = GzEncoder::new(Vec::new(), Compression::default());
        let mut builder = tar::Builder::new(encoder);
        for (path, data, mode) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(data.len() as u64);
            header.set_mode(*mode);
            header.set_cksum();
            builder.append_data(&mut header, path, *data).unwrap();
        }
        builder.into_inner().unwrap().finish().unwrap()
    }

    #[test]
    fn replaces_binary_and_mcpp_while_keeping_unrelated_files() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("openidea");
        fs::write(&exe, b"old bin").unwrap();
        fs::create_dir_all(dir.path().join("mcpp/bin")).unwrap();
        fs::write(dir.path().join("mcpp/bin/mcpp-ide"), b"old ide").unwrap();
        fs::write(dir.path().join("user-notes.txt"), b"keep me").unwrap();

        let archive = make_tarball(&[
            ("openidea-mcpp/openidea", b"new bin", 0o755),
            ("openidea-mcpp/mcpp/bin/mcpp-ide", b"new ide", 0o755),
            ("openidea-mcpp/mcpp/bin/mcppls", b"new ls", 0o755),
            ("openidea-mcpp/share/icons/hicolor/scalable/apps/openidea-mcpp.svg", b"<svg/>", 0o644),
        ]);
        install(&exe, &archive).unwrap();

        assert_eq!(fs::read(&exe).unwrap(), b"new bin");
        assert_eq!(fs::read(dir.path().join("mcpp/bin/mcpp-ide")).unwrap(), b"new ide");
        assert_eq!(fs::read(dir.path().join("mcpp/bin/mcppls")).unwrap(), b"new ls");
        assert_eq!(
            fs::read(dir.path().join("share/icons/hicolor/scalable/apps/openidea-mcpp.svg")).unwrap(),
            b"<svg/>"
        );
        assert_eq!(fs::read(dir.path().join("user-notes.txt")).unwrap(), b"keep me");
    }

    #[test]
    fn rejects_invalid_archives_without_modifying_install_dir() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("openidea");
        fs::write(&exe, b"old bin").unwrap();

        for bad in [
            make_tarball(&[("openidea-mcpp/mcpp/bin/mcpp-ide", b"only service", 0o755)]),
            make_tarball(&[("other-root/openidea", b"wrong root", 0o755)]),
        ] {
            assert!(install(&exe, &bad).is_err());
            assert_eq!(fs::read(&exe).unwrap(), b"old bin");
        }
    }

    #[test]
    fn rejects_path_traversal_and_escaping_symlinks() {
        assert!(strip_archive_root(Path::new("openidea-mcpp/../escape")).is_err());
        assert!(strip_archive_root(Path::new("/etc/passwd")).is_err());
        #[cfg(unix)]
        {
            assert!(validate_relative_symlink(Path::new("mcpp/bin/tool"), Path::new("../backend/tool")).is_ok());
            assert!(validate_relative_symlink(Path::new("mcpp/bin/tool"), Path::new("../../../etc/passwd")).is_err());
            assert!(validate_relative_symlink(Path::new("mcpp/bin/tool"), Path::new("/bin/sh")).is_err());
        }
    }
}
