// [INPUT]: NSH 提供的命令行参数和已签名宿主的绝对路径。
// [OUTPUT]: 以当前进程及原参数运行开发包内的 NSH 宿主。
// [POS]: NSH 生成宿主路径上的启动器。保留原生测试和热更新控制。
// [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md

use std::{env, os::unix::process::CommandExt, process::Command};

fn main() {
    let host = env!("BLUEAT_BUNDLED_NSH_HOST");
    let error = Command::new(host).args(env::args_os().skip(1)).exec();
    eprintln!("Could not launch the signed BlueAT development host: {error}");
    std::process::exit(1);
}
