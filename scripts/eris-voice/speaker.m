// Private stdin protocol: one JSON {text,lang,voice} per line, voice optional. The parent
// terminates the helper to interrupt both inference and buffered audio. Weights stay mapped
// between completed turns. Started with --pipe, the helper plays nothing: it prints each piece as
// `pcm <base64 of mono 16-bit little-endian samples at 24 kHz>`, and the desk plays them through
// its own speaker, where her voice can be taken out of the microphone (ADR 0759).
#import <AVFoundation/AVFoundation.h>
#import <Foundation/Foundation.h>
#include "qwen_tts.h"
#include "qwen_tts_audio.h"
#include <math.h>
#include "qwen_tts_thread.h"

@interface Output : NSObject
@property(nonatomic, strong) AVAudioEngine *engine;
@property(nonatomic, strong) AVAudioPlayerNode *player;
@property(nonatomic, strong) AVAudioFormat *format;
@property(nonatomic, strong) NSMutableData *recording;
@property(nonatomic, strong) dispatch_group_t buffers;
@property(nonatomic, strong) dispatch_semaphore_t slots;
@property BOOL pipe;
@property BOOL started;
@end
@implementation Output
@end

// One piece of her voice for the desk: Apple's processors are little-endian, as the desk reads it.
static void pipeOut(const float *samples, int count) {
    NSMutableData *pcm = [NSMutableData dataWithLength:(NSUInteger)count * sizeof(int16_t)];
    int16_t *to = pcm.mutableBytes;
    for (int i = 0; i < count; i++) to[i] = (int16_t)lrintf(fmaxf(-1.0f, fminf(1.0f, samples[i])) * 32767.0f);
    printf("pcm %s\n", [pcm base64EncodedStringWithOptions:0].UTF8String);
    fflush(stdout);
}

static int play(const float *samples, int count, void *opaque) {
    @autoreleasepool {
        Output *out = (__bridge Output *)opaque;
        if (count <= 0) return 0;
        if (out.pipe) {
            if (!out.started) {
                out.started = YES;
                puts("playing");
            }
            pipeOut(samples, count);
            return 0;
        }
        if (out.recording) {
            [out.recording appendBytes:samples length:(NSUInteger)count * sizeof(float)];
            out.started = YES;
            return 0;
        }
        if (dispatch_semaphore_wait(out.slots, dispatch_time(DISPATCH_TIME_NOW, 8 * NSEC_PER_SEC))) return -1;
        AVAudioPCMBuffer *buf = [[AVAudioPCMBuffer alloc] initWithPCMFormat:out.format frameCapacity:count];
        if (!buf) return -1;
        buf.frameLength = count;
        memcpy(buf.floatChannelData[0], samples, (size_t)count * sizeof(float));
        dispatch_group_enter(out.buffers);
        [out.player scheduleBuffer:buf completionCallbackType:AVAudioPlayerNodeCompletionDataPlayedBack
                 completionHandler:^(AVAudioPlayerNodeCompletionCallbackType _) {
            dispatch_semaphore_signal(out.slots);
            dispatch_group_leave(out.buffers);
        }];
        if (!out.started) {
            out.started = YES;
            puts("playing");
            fflush(stdout);
        }
        return 0;
    }
}

// Remove recording-room silence at the edges and fit the scripted cue without changing pitch.
static BOOL saveRecording(NSData *recording, NSURL *file, double cue) {
    const float *samples = recording.bytes;
    int count = (int)(recording.length / sizeof(float));
    int first = 0, last = count;
    while (first < last && fabsf(samples[first]) < 0.005f) first++;
    while (last > first && fabsf(samples[last - 1]) < 0.005f) last--;
    if (first == last) return NO;
    first = MAX(0, first - 1440);
    last = MIN(count, last + 2400);
    samples += first;
    count = last - first;
    float *fit = NULL;
    if (cue > 0 && count > cue * 24000) {
        int frames = 0;
        if (qwen_audio_time_stretch(samples, count, (float)(count / (cue * 24000)), 24000, &fit, &frames)) return NO;
        samples = fit;
        count = frames;
    }
    BOOL saved = qwen_tts_write_wav(file.fileSystemRepresentation, samples, count, 24000) == 0;
    free(fit);
    return saved;
}

static BOOL speak(qwen_tts_ctx_t *model, NSString *text, NSString *lang, NSString *voice,
                  NSURL *file, double cue, BOOL pipe) {
    // The preset the person picked (ADR 0618), else Aiden, the bright, sunny male voice (ADR
    // 0446). The 0.6B model takes no style instruction, so the preset carries the tone, in Korean
    // and English alike. A voice this model does not have falls back to Aiden: no reply fails.
    int speaker = voice.length ? qwen_tts_resolve_speaker(model, voice.UTF8String) : -1;
    if (speaker < 0) speaker = qwen_tts_resolve_speaker(model, "aiden");
    if (speaker < 0) return NO;
    qwen_tts_set_language(model, [lang isEqualToString:@"ko"] ? "Korean" : "English");
    // The language setter also chooses a default speaker. Eris keeps her own across languages.
    qwen_tts_set_speaker(model, speaker);
    Output *out = [Output new];
    out.format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:24000 channels:1];
    out.buffers = dispatch_group_create();
    out.slots = dispatch_semaphore_create(5);
    if (file) {
        out.recording = [NSMutableData data];
    } else if (pipe) {
        out.pipe = YES;
    } else {
        out.engine = [AVAudioEngine new];
        out.player = [AVAudioPlayerNode new];
        [out.engine attachNode:out.player];
        [out.engine connect:out.player to:out.engine.mainMixerNode format:out.format];
        if (![out.engine startAndReturnError:NULL]) return NO;
        [out.player play];
    }
    qwen_tts_set_audio_callback(model, play, (__bridge void *)out);
    BOOL ok = YES;
    while (text.length && ok) {
        NSUInteger end = MIN((NSUInteger)350, text.length);
        if (end < text.length) {
            NSRange first = NSMakeRange(0, end);
            NSRange cut = [text rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@".!?。！？\n"]
                                                 options:NSBackwardsSearch range:first];
            if (cut.location == NSNotFound)
                cut = [text rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet
                                             options:NSBackwardsSearch range:first];
            if (cut.location != NSNotFound) end = NSMaxRange(cut);
            end = NSMaxRange([text rangeOfComposedCharacterSequenceAtIndex:end - 1]);
        }
        NSString *part = [[text substringToIndex:end] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        if (part.length) {
            float *audio = NULL;
            int frames = 0;
            ok = qwen_tts_generate(model, part.UTF8String, &audio, &frames) == 0;
            free(audio);
        }
        text = [text substringFromIndex:end];
    }
    if (dispatch_group_wait(out.buffers, dispatch_time(DISPATCH_TIME_NOW, 12 * NSEC_PER_SEC))) ok = NO;
    [out.player stop];
    [out.engine stop];
    qwen_tts_set_audio_callback(model, NULL, NULL);
    return ok && out.started && (!file || saveRecording(out.recording, file, cue));
}

int main(int argc, char **argv) {
    BOOL render = (argc == 4 || argc == 5) && strcmp(argv[2], "--render") == 0;
    BOOL pipe = argc == 3 && strcmp(argv[2], "--pipe") == 0;
    if ((!render && !pipe && argc != 2) || strlen(argv[1]) >= sizeof(((qwen_tts_ctx_t *)0)->model_dir)) return 2;
    double cue = argc == 5 ? strtod(argv[4], NULL) : 0;
    if (argc == 5 && (!isfinite(cue) || cue < 0.2 || cue > 3600)) return 2;
    qwen_set_threads(4);
    qwen_tts_ctx_t *model = qwen_tts_load_ex(argv[1], 1, 1, 0);
    if (!model) return 1;
    model->stream = 1;
    model->stream_chunk_frames = 5;
    char *line = NULL;
    size_t capacity = 0;
    while (getline(&line, &capacity, stdin) > 0) @autoreleasepool {
        NSData *data = [NSData dataWithBytes:line length:strlen(line)];
        NSDictionary *request = [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
        if (![request isKindOfClass:NSDictionary.class]) return 2;
        NSString *text = request[@"text"];
        NSString *lang = request[@"lang"];
        NSString *voice = request[@"voice"];
        if (![text isKindOfClass:NSString.class] || !text.length ||
            !([lang isEqual:@"ko"] || [lang isEqual:@"en"])) return 2;
        if (![voice isKindOfClass:NSString.class] || voice.length > 32) voice = nil;
        NSURL *file = render ? [NSURL fileURLWithPath:@(argv[3])] : nil;
        if (file) model->seed = 42;
        if (!speak(model, text, lang, file ? nil : voice, file, cue, pipe)) return 1;
        puts("done");
        fflush(stdout);
        if (file) break;
    }
    free(line);
    qwen_tts_unload(model);
    return 0;
}
