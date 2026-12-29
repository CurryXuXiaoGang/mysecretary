// 在单独的线程里定时：标签页藏在后面时，浏览器把页面自己的定时放慢，能晚将近一分钟；这里的不会。
// 单独一个文件：网页的安全头不许内联脚本
onmessage = ({ data: [id, ms] }) => setTimeout(() => postMessage(id), ms);
