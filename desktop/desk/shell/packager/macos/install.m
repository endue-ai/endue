// Install the app from a disk image into a writable Applications folder, including a user-renamed
// Desk. The signed bundle identifier and executable identify the app independently of its filename.
// Then put the endue command the app carries on PATH (ADR 0446): --no-cli installs the app alone,
// --cli-only copies only the command, to ~/.local/share/endue/cli or --cli-dir.
#import <Foundation/Foundation.h>
#import <Security/Security.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>

static NSString *const appID = @"ai.endue.desktop";
static NSFileManager *files(void) { return NSFileManager.defaultManager; }

static int refuse(NSString *reason) {
    fprintf(stderr, "endue: %s\n", reason.UTF8String);
    return 1;
}

static BOOL present(NSURL *url, struct stat *info) {
    return lstat(url.fileSystemRepresentation, info) == 0;
}

static BOOL ours(NSURL *url) {
    struct stat info;
    if (!present(url, &info) || !S_ISDIR(info.st_mode)) return NO;
    NSURL *plist = [url URLByAppendingPathComponent:@"Contents/Info.plist"];
    NSDictionary *metadata = [NSDictionary dictionaryWithContentsOfURL:plist];
    return [metadata[@"CFBundleIdentifier"] isEqual:appID] &&
           [metadata[@"CFBundleExecutable"] isEqual:@"endue-desk"];
}

static BOOL sealed(NSURL *url) {
    SecStaticCodeRef code = NULL;
    OSStatus status = SecStaticCodeCreateWithPath((__bridge CFURLRef)url, kSecCSDefaultFlags, &code);
    if (status != errSecSuccess) return NO;
    status = SecStaticCodeCheckValidity(code, kSecCSStrictValidate | kSecCSCheckAllArchitectures |
                                       kSecCSCheckNestedCode, NULL);
    CFRelease(code);
    return status == errSecSuccess;
}

static int install(NSURL *source, NSURL *folder, NSURL *chosen, NSURL **installed) {
    NSError *error = nil;
    if (!ours(source) || !sealed(source)) return refuse(@"The source app's identity or signature is invalid.");
    NSURL *target = chosen;
    if (!target) {
        NSArray *entries = [files() contentsOfDirectoryAtURL:folder includingPropertiesForKeys:nil
                                                     options:NSDirectoryEnumerationSkipsHiddenFiles error:&error];
        if (!entries) return refuse(error.localizedDescription);
        for (NSURL *entry in entries) {
            if ([entry.pathExtension caseInsensitiveCompare:@"app"] != NSOrderedSame || !ours(entry)) continue;
            if (target) return refuse(@"Several Desk installations were found. Choose one with --to.");
            target = entry;
        }
        if (!target) target = [folder URLByAppendingPathComponent:@"endue.app"];
    }
    if ([target.pathExtension caseInsensitiveCompare:@"app"] != NSOrderedSame ||
        [target.URLByResolvingSymlinksInPath.path isEqual:source.URLByResolvingSymlinksInPath.path])
        return refuse(@"Choose a destination .app outside the disk image.");
    struct stat before;
    BOOL updating = present(target, &before);
    if (updating && (!ours(target) || !sealed(target)))
        return refuse(@"Another app or file occupies that location. Choose an available .app path with --to.");
    if (!updating && errno != ENOENT) return refuse(@"The destination could not be inspected.");

    NSString *pattern = [[target.URLByDeletingLastPathComponent path] stringByAppendingPathComponent:@".endue-install.XXXXXX"];
    char *buffer = strdup(pattern.fileSystemRepresentation);
    if (!buffer) return refuse(@"Could not allocate a staging path.");
    char *path = mkdtemp(buffer);
    if (!path) { free(buffer); return refuse(@"Cannot stage the app here. Choose a writable Applications folder."); }
    NSURL *temporary = [NSURL fileURLWithFileSystemRepresentation:path isDirectory:YES relativeToURL:nil];
    free(buffer);
    NSURL *stage = [temporary URLByAppendingPathComponent:@"endue.app"];
    int result = 1;
    if (![files() copyItemAtURL:source toURL:stage error:&error]) {
        refuse(error.localizedDescription);
    } else if (!ours(stage) || !sealed(stage)) {
        refuse(@"The copied app did not pass signature verification.");
    } else {
        struct stat current;
        BOOL same = !updating || (present(target, &current) &&
                    current.st_dev == before.st_dev && current.st_ino == before.st_ino);
        if (!same || renamex_np(stage.fileSystemRepresentation, target.fileSystemRepresentation,
                                updating ? RENAME_SWAP : RENAME_EXCL) != 0) {
            refuse(@"The destination changed during installation. Check the location and try again.");
        } else {
            printf("Installed endue at %s\n", target.fileSystemRepresentation);
            *installed = target;
            result = 0;
        }
    }
    [files() removeItemAtURL:temporary error:NULL];
    return result;
}

// A folder an endue CLI ships in: its activator says so on its second line (see cli/activate).
static BOOL cliFolder(NSURL *folder) {
    NSString *text = [NSString stringWithContentsOfURL:[folder URLByAppendingPathComponent:@"activate"]
                                              encoding:NSUTF8StringEncoding error:NULL];
    NSArray *lines = [text componentsSeparatedByString:@"\n"];
    return lines.count > 1 && ([lines[1] hasPrefix:@"# endue CLI"] ||
                               [lines[1] hasPrefix:@"# Expose the two packaged commands"]);
}

// Link endue and desk from `cli` into ~/.local/bin and name that folder in the shell's startup file.
static int activate(NSURL *cli) {
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:@"/bin/sh"];
    task.arguments = @[[cli URLByAppendingPathComponent:@"activate"].path, @"--profile"];
    NSError *error = nil;
    if (!cliFolder(cli) || ![task launchAndReturnError:&error]) return refuse(@"This app carries no endue command.");
    [task waitUntilExit];
    return task.terminationStatus == 0 ? 0 : 1;
}

// Copy the app's signed CLI to `prefix`/bin, replacing an earlier endue CLI there, then activate it.
static int installCli(NSURL *source, NSURL *prefix) {
    NSError *error = nil;
    if (!ours(source) || !sealed(source)) return refuse(@"The source app's identity or signature is invalid.");
    NSURL *cli = [source URLByAppendingPathComponent:@"Contents/Resources/cli"];
    if (!cliFolder(cli)) return refuse(@"This app carries no endue command.");
    struct stat before;
    BOOL replacing = present(prefix, &before);
    if (replacing && !cliFolder([prefix URLByAppendingPathComponent:@"bin"]))
        return refuse(@"That folder holds something other than the endue CLI. Choose another with --cli-dir.");
    NSURL *parent = prefix.URLByDeletingLastPathComponent;
    if (![files() createDirectoryAtURL:parent withIntermediateDirectories:YES attributes:nil error:&error])
        return refuse(error.localizedDescription);
    NSString *pattern = [parent.path stringByAppendingPathComponent:@".endue-cli.XXXXXX"];
    char *buffer = strdup(pattern.fileSystemRepresentation);
    char *path = buffer ? mkdtemp(buffer) : NULL;
    if (!path) { free(buffer); return refuse(@"Cannot stage the command there. Choose a writable --cli-dir."); }
    NSURL *temporary = [NSURL fileURLWithFileSystemRepresentation:path isDirectory:YES relativeToURL:nil];
    free(buffer);
    NSURL *stage = [temporary URLByAppendingPathComponent:@"cli"];
    NSURL *bin = [stage URLByAppendingPathComponent:@"bin"];
    int result = 1;
    if (![files() createDirectoryAtURL:stage withIntermediateDirectories:NO attributes:nil error:&error] ||
        ![files() copyItemAtURL:cli toURL:bin error:&error]) {
        refuse(error.localizedDescription);
    } else if (!sealed([bin URLByAppendingPathComponent:@"endue"]) ||
               !sealed([bin URLByAppendingPathComponent:@"desk"])) {
        refuse(@"The copied command did not pass signature verification.");
    } else if (renamex_np(stage.fileSystemRepresentation, prefix.fileSystemRepresentation,
                          replacing ? RENAME_SWAP : RENAME_EXCL) != 0) {
        refuse(@"The folder changed during installation. Check it and try again.");
    } else {
        printf("Installed the endue command at %s\n", [prefix URLByAppendingPathComponent:@"bin"].fileSystemRepresentation);
        result = 0;
    }
    [files() removeItemAtURL:temporary error:NULL];
    return result == 0 ? activate([prefix URLByAppendingPathComponent:@"bin"]) : result;
}

static NSURL *defaultCliDir(void) {
    const char *data = getenv("XDG_DATA_HOME");
    const char *home = getenv("HOME");
    NSString *base = data && data[0] == '/' ? @(data) :
        [(home && home[0] == '/' ? @(home) : NSHomeDirectory()) stringByAppendingPathComponent:@".local/share"];
    return [NSURL fileURLWithPath:[base stringByAppendingPathComponent:@"endue/cli"] isDirectory:YES];
}

int main(int argc, char **argv) {
    @autoreleasepool {
        NSURL *folder = [NSURL fileURLWithPath:@"/Applications" isDirectory:YES];
        NSURL *chosen = nil;
        NSURL *cliDir = defaultCliDir();
        BOOL cli = YES, cliOnly = NO;
        for (int i = 1; i < argc; i++) {
            NSString *option = [NSString stringWithUTF8String:argv[i]];
            if ([option isEqual:@"--no-cli"]) { cli = NO; continue; }
            if ([option isEqual:@"--cli-only"]) { cliOnly = YES; continue; }
            if (i + 1 >= argc || (![option isEqual:@"--apps-dir"] && ![option isEqual:@"--to"] &&
                                  ![option isEqual:@"--cli-dir"]))
                return refuse(@"Usage: install-endue [--apps-dir FOLDER] [--to /path/to/Chosen.app] "
                              @"[--no-cli | --cli-only [--cli-dir FOLDER]]");
            NSString *arg = [NSString stringWithUTF8String:argv[++i]];
            if (!arg.isAbsolutePath) return refuse(@"Choose an absolute installation path.");
            NSURL *url = [NSURL fileURLWithPath:arg.stringByStandardizingPath];
            if ([option isEqual:@"--to"]) chosen = url;
            else if ([option isEqual:@"--cli-dir"]) cliDir = url;
            else folder = url;
        }
        if (cliOnly && !cli) return refuse(@"Choose --no-cli or --cli-only, not both.");
        NSURL *tool = [NSURL fileURLWithPath:NSProcessInfo.processInfo.arguments.firstObject].URLByResolvingSymlinksInPath;
        NSURL *source = tool.URLByDeletingLastPathComponent.URLByDeletingLastPathComponent.URLByDeletingLastPathComponent;
        if (cliOnly) return installCli(source, cliDir);
        NSURL *parent = chosen ? chosen.URLByDeletingLastPathComponent : folder;
        int lock = open(parent.fileSystemRepresentation, O_RDONLY | O_DIRECTORY);
        if (lock == -1 || flock(lock, LOCK_EX) == -1)
            return refuse(@"Cannot open the destination folder. Choose an existing writable folder.");
        NSURL *installed = nil;
        int status = install(source, folder, chosen, &installed);
        close(lock);
        if (status != 0 || !cli) return status;
        // The app stays installed when its command cannot go on PATH: the reason is above.
        NSURL *commands = [installed URLByAppendingPathComponent:@"Contents/Resources/cli"];
        if (activate(commands) != 0)
            fprintf(stderr, "endue: The app is installed. Run %s/endue to use its command.\n",
                    commands.fileSystemRepresentation);
        return 0;
    }
}
