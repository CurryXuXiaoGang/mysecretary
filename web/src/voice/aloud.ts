import { getLang } from '../i18n';

// 把回复读出来。只用设备自带的声音，回复的文字不给别人；开关只记在这个浏览器里，和手机的「语音播报」无关
const KEY = 'readAloud';
export const canRead = () => 'speechSynthesis' in window;
export const isOn = () => canRead() && localStorage.getItem(KEY) !== null;

let turn = 0; // 换了一条、停了都加一：等声音列表时停掉的，等到了也不读
let quiet = false; // 正在录音，读出来会被录进去

export function stop() {
  turn++;
  if (canRead()) speechSynthesis.cancel();
}
export function hush(on: boolean) {
  quiet = on;
  if (on) stop();
}

// 苹果电脑上一种语言有一二十个声音，排在前面的是搞怪的（Eddy、Albert），平时用的是这两个
const USUAL = /^(ting-?ting|婷婷|samantha)/i;
async function voice(): Promise<SpeechSynthesisVoice | undefined> {
  if (!speechSynthesis.getVoices().length) { // 刚打开的浏览器里是空的，过一会儿才有：Chrome 要一秒多
    await new Promise<void>((resolve) => {
      const done = () => {
        speechSynthesis.removeEventListener('voiceschanged', done);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, 5000);
      speechSynthesis.addEventListener('voiceschanged', done);
    });
  }
  const lang = getLang(), locale = lang === 'zh' ? 'zh-CN' : 'en-US';
  const score = (v: SpeechSynthesisVoice) => (v.default ? 4 : 0) + (USUAL.test(v.name) ? 2 : 0) + (v.lang.replace('_', '-') === locale ? 1 : 0);
  // 粤语也标成中文（zh-HK）：读普通话听不懂，不算
  return speechSynthesis.getVoices().filter((v) => v.localService && v.lang.slice(0, 2).toLowerCase() === lang && !/^zh.*hk/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0];
}

// iPhone 上第一次出声要在点击里：打开开关、点「发送」时先空读一下，回复到了才读得出来
const unlock = () => speechSynthesis.speak(new SpeechSynthesisUtterance(''));
export const warmUp = () => { if (isOn()) unlock(); };

// 返回打开了没有；没有本机的声音就打不开
export async function turnOn(): Promise<boolean> {
  unlock();
  if (!(await voice())) return false;
  localStorage.setItem(KEY, '1');
  return true;
}
export function turnOff() {
  localStorage.removeItem(KEY);
  stop();
}

// 一句一句交给它：太长的一段，Chrome 会读到一半停住。编号（1. ）、缩写（a.m. ）、小数和网址里的标点不算一句完了。
// 不能用往回看的写法 (?<…)：iPhone 系统 16.3 以前的 Safari 不认识，整个网页都打不开
const SENTENCE = /.+?(?:[。！？]+|[!?]+(?=\s|$)|[^\d\s.]{2}\.(?=\s+[A-Z])|\n|$)/gs;
export async function read(text: string) {
  if (!isOn() || quiet) return;
  stop();
  const mine = turn, by = await voice();
  if (!by || mine !== turn) return;
  for (const part of text.match(SENTENCE) ?? []) {
    if (!part.trim()) continue;
    const line = new SpeechSynthesisUtterance(part);
    line.voice = by;
    line.lang = by.lang;
    speechSynthesis.speak(line);
  }
}
