//! The Chinese (Simplified) rules. Every language's file says the same commands (a test compares them): a
//! new command is a row in each. Lines come with or without spaces;
//! the verb first: 打开 Slack.

use super::{Make, Rule, bare};
use crate::{Amount, Command, Dir, FixOp, ListenOp, Opening, SystemOp, WindowOp};

const fn rule(pattern: &'static str, make: Make) -> Rule {
    Rule { pattern, make }
}

pub(super) const RULES: &[Rule] = &[
    rule("停", Make::Just(|| Command::Stop)),
    rule("停止", Make::Just(|| Command::Stop)),
    rule("停下", Make::Just(|| Command::Stop)),
    rule("全部停止", Make::Just(|| Command::StopAll)),
    rule("全部停下", Make::Just(|| Command::StopAll)),
    rule("都停下", Make::Just(|| Command::StopAll)),
    rule("全都停下", Make::Just(|| Command::StopAll)),
    rule("全部恢复", Make::Just(|| Command::ResumeAll)),
    rule("恢复", Make::Just(|| Command::ResumeAll)),
    rule("都恢复", Make::Just(|| Command::ResumeAll)),
    rule("恢复一切", Make::Just(|| Command::ResumeAll)),
    rule("接着说", Make::Just(|| Command::GoOn)),
    rule("继续说", Make::Just(|| Command::GoOn)),
    rule("再说一遍", Make::Just(|| Command::SayAgain)),
    rule("再说一次", Make::Just(|| Command::SayAgain)),
    rule("取消", Make::Just(|| Command::Cancel)),
    rule("撤回", Make::Just(|| Command::Undo)),
    rule("撤回刚才的操作", Make::Just(|| Command::Undo)),
    rule("编号", Make::Just(|| Command::ShowNumbers)),
    rule("显示编号", Make::Just(|| Command::ShowNumbers)),
    rule("网格", Make::Just(|| Command::ShowGrid)),
    rule("显示网格", Make::Just(|| Command::ShowGrid)),
    rule(
        "向下",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "向下滚动",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "向上",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "向上滚动",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "到底部",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "滚到底部",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "到顶部",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::End)),
    ),
    rule(
        "滚到顶部",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::End)),
    ),
    rule(
        "一直往下",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Keep)),
    ),
    rule(
        "一直往上",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Keep)),
    ),
    rule("继续", Make::Just(|| Command::More)),
    rule("再来一次", Make::Just(|| Command::More)),
    rule("左半屏", Make::Just(|| Command::Window(WindowOp::LeftHalf))),
    rule(
        "右半屏",
        Make::Just(|| Command::Window(WindowOp::RightHalf)),
    ),
    rule("全屏", Make::Just(|| Command::Window(WindowOp::Full))),
    rule("下一个窗口", Make::Just(|| Command::Window(WindowOp::Next))),
    rule(
        "上一个窗口",
        Make::Just(|| Command::Window(WindowOp::Previous)),
    ),
    rule("关闭窗口", Make::Just(|| Command::Window(WindowOp::Close))),
    rule("最小化", Make::Just(|| Command::Window(WindowOp::Minimize))),
    rule("退出这个应用", Make::Just(|| Command::QuitApp(None))),
    rule("复制", Make::Just(|| Command::Keys("cmd+c".into()))),
    rule("粘贴", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("剪切", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule("撤销", Make::Just(|| Command::Keys("cmd+z".into()))),
    rule("重做", Make::Just(|| Command::Keys("cmd+shift+z".into()))),
    rule("全选", Make::Just(|| Command::Keys("cmd+a".into()))),
    rule("保存", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("听写", Make::Just(|| Command::Dictation(true))),
    rule("开始听写", Make::Just(|| Command::Dictation(true))),
    rule("结束听写", Make::Just(|| Command::Dictation(false))),
    rule(
        "删掉那句话",
        Make::Just(|| Command::Fix(FixOp::DeleteSentence)),
    ),
    rule(
        "最后一个词重来",
        Make::Just(|| Command::Fix(FixOp::RetryWord)),
    ),
    rule("大声点", Make::Just(|| Command::System(SystemOp::VolumeUp))),
    rule(
        "调高音量",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "小声点",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "调低音量",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule("关掉声音", Make::Just(|| Command::System(SystemOp::Mute))),
    rule("调亮", Make::Just(|| Command::System(SystemOp::Brighter))),
    rule("亮一点", Make::Just(|| Command::System(SystemOp::Brighter))),
    rule("调暗", Make::Just(|| Command::System(SystemOp::Dimmer))),
    rule("暗一点", Make::Just(|| Command::System(SystemOp::Dimmer))),
    rule("锁屏", Make::Just(|| Command::System(SystemOp::Lock))),
    rule("截屏", Make::Just(|| Command::System(SystemOp::Screenshot))),
    rule("截图", Make::Just(|| Command::System(SystemOp::Screenshot))),
    // #1259: other ways to say the system commands above.
    rule(
        "屏幕截图",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "截个图",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "截一下屏",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "声音大一点",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "声音小一点",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "屏幕调亮",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule("屏幕调暗", Make::Just(|| Command::System(SystemOp::Dimmer))),
    rule("锁定屏幕", Make::Just(|| Command::System(SystemOp::Lock))),
    rule(
        "深色模式",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "浅色模式",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "打开勿扰模式",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(true))),
    ),
    rule(
        "关闭勿扰模式",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(false))),
    ),
    rule(
        "打开深色模式",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "关闭深色模式",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule("重启", Make::Just(|| Command::System(SystemOp::Restart))),
    rule("退出登录", Make::Just(|| Command::System(SystemOp::LogOut))),
    rule("注销", Make::Just(|| Command::System(SystemOp::LogOut))),
    rule("艾瑞斯休息", Make::Just(|| Command::Listen(ListenOp::Rest))),
    rule("休息吧", Make::Just(|| Command::Listen(ListenOp::Rest))),
    rule("艾瑞斯", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule("厄里斯", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule("eris", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule(
        "你听到了什么",
        Make::Just(|| Command::Listen(ListenOp::WhatHeard)),
    ),
    rule(
        "我能说什么",
        Make::Just(|| Command::Listen(ListenOp::WhatCanISay)),
    ),
    rule(
        "新标签页",
        Make::Just(|| Command::Verb("tab.new".into(), None)),
    ),
    rule(
        "关闭标签页",
        Make::Just(|| Command::Verb("tab.close".into(), None)),
    ),
    rule(
        "下一个标签页",
        Make::Just(|| Command::Verb("tab.next".into(), None)),
    ),
    rule(
        "上一个标签页",
        Make::Just(|| Command::Verb("tab.previous".into(), None)),
    ),
    rule("后退", Make::Just(|| Command::Verb("back".into(), None))),
    rule("返回", Make::Just(|| Command::Verb("back".into(), None))),
    rule("前进", Make::Just(|| Command::Verb("forward".into(), None))),
    rule("刷新", Make::Just(|| Command::Verb("reload".into(), None))),
    rule("新邮件", Make::Just(|| Command::Verb("new".into(), None))),
    rule("新消息", Make::Just(|| Command::Verb("new".into(), None))),
    rule("回复", Make::Just(|| Command::Verb("reply".into(), None))),
    rule("发送", Make::Just(|| Command::Verb("send".into(), None))),
    rule("静音", Make::Just(|| Command::Verb("mute".into(), None))),
    rule(
        "摄像头",
        Make::Just(|| Command::Verb("camera".into(), None)),
    ),
    rule(
        "离开会议",
        Make::Just(|| Command::Verb("leave".into(), None)),
    ),
    rule("播放", Make::Just(|| Command::Verb("play".into(), None))),
    rule("暂停", Make::Just(|| Command::Verb("play".into(), None))),
    rule("下一首", Make::Just(|| Command::Verb("next".into(), None))),
    rule(
        "上一首",
        Make::Just(|| Command::Verb("previous".into(), None)),
    ),
    rule("第{}个", Make::Number(Command::Pick)),
    rule("{}号", Make::Number(Command::Pick)),
    rule("{}", Make::Number(Command::Pick)),
    rule("打开{}", Make::Open(Opening::Either)),
    rule("把{}打开", Make::Open(Opening::Either)),
    rule("启动{}", Make::Open(Opening::Launches)),
    rule("退出{}", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("关闭{}", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("切换到{}", Make::App(Command::SwitchApp)),
    rule("我说的是{}", Make::Words(|said| Command::Meant(bare(said)))),
    rule("点击{}", Make::Words(|said| Command::Press(bare(said)))),
    rule("按下{}", Make::Words(|said| Command::Press(bare(said)))),
    rule("输入{}", Make::Words(Command::Type)),
    rule(
        "前往{}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "网址{}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "搜索{}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
    rule(
        "查找{}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
];
