import { readFileSync,statSync } from 'node:fs';
import { basename,extname } from 'node:path';
import { parseArgs } from 'node:util';
import { once } from 'node:events';
import { check,limitBytes,safeMessage } from './common.mjs';
import { openMailbox,importAudio } from './library.mjs';
import { browser,startServer,openInBrowser } from './server.mjs';
import { callTool } from './tools.mjs';
const help=`留声匣 · Voice Mailbox

node src/cli.mjs open                     使用本机浏览器打开信箱和设置
node src/cli.mjs serve                    在终端显示私有访问地址，Ctrl+C 关闭
node src/cli.mjs status                   查看配置状态，不联网
node src/cli.mjs tags [服务]              查看该服务的语气提示
node src/cli.mjs find [关键词]            检索已存语音
node src/cli.mjs import "文件.mp3" [--title 标题] [--folder 分组] [--text 文字稿] [--favorite]
node src/cli.mjs speak --scene daily      从标准输入读取正文并合成（可能计费）
node src/cli.mjs speak --text "你好" [--provider 服务] [--scene daily|work|soft] [--title 标题] [--folder 分组] [--fresh]
服务可选 elevenlabs / minimax / qwen / moss / compatible / custom。仅在本机设置页或环境变量中提供密钥。`;
async function main([cmd='help',...args]){
  if(['-h','help','--help'].includes(cmd)){console.log(help);return;}
  if(cmd==='open'){console.log((await openInBrowser()).message);return;}
  const box=openMailbox();
  try {
    if(['serve','open-child'].includes(cmd)){
      const {server,url}=await startServer(box);
      try{
        if(cmd==='open-child'){await browser(url);process.send?.({ready:true});}
        else console.log('仅本机可访问，请勿分享此地址。\n'+url);
        await once(server,'close');
      }finally{server.close();}
      return;
    }
    let result;
    if(cmd==='status')result=await callTool(box,'mailbox_status');
    else if(cmd==='tags')result=await callTool(box,'mailbox_tags',args[0]?{provider:args[0]}:{});
    else if(cmd==='find')result=await callTool(box,'mailbox_find',{query:args.join(' ')});
    else if(['speak','import'].includes(cmd)){
      const opt={title:{type:'string'},folder:{type:'string'},text:{type:'string'},favorite:{type:'boolean'}};
      if(cmd==='speak')Object.assign(opt,{provider:{type:'string'},scene:{type:'string'},fresh:{type:'boolean'}});
      const {values,positionals}=parseArgs({args,options:opt,allowPositionals:true});
      if(cmd==='import'){
        const [file]=positionals;
        check(file && positionals.length===1,'请指定一个本机音频文件');
        const st=statSync(file);
        check(st.isFile()&&st.size<=limitBytes,'请指定小于 32 MiB 的音频文件');
        const record=importAudio(box,readFileSync(file),{title:values.title || basename(file,extname(file)).slice(0,96),
          folder:values.folder,transcript:values.text,favorite:values.favorite});
        result={id:record.id,title:record.title,reused:!!record.reused};
      } else {
        check(!positionals.length,'请用 --text 或标准输入提供稿件');
        if(!values.text){
          check(!process.stdin.isTTY,'请提供朗读文字');
          let text='';process.stdin.setEncoding('utf8');
          for await(const part of process.stdin){text+=part;check(text.length<=8192,'朗读内容过长');}
          values.text=text;
        }
        result=await callTool(box,'mailbox_speak',{...values,direct:true});
      }
    }else check(false,'未知命令，请运行 help');
    console.log(JSON.stringify(result,null,2));
  }finally{box.close();}
}
main(process.argv.slice(2)).catch(e=>{console.error(safeMessage(e));process.exitCode=1;});
