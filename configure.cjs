#!/usr/bin/env node
'use strict';

// 更换仓库或分支时，同步项目链接和中英文说明中的版本徽章。无需登录或密钥。
const fs = require('node:fs');
const path = require('node:path');

const usage = '用法：node configure.cjs https://github.com/用户名/仓库名 [分支名，省略时沿用当前配置]';
const args = process.argv.slice(2);

function configure(input, branch) {
  // 仅接受 GitHub 仓库主页，拒绝带账号令牌、查询参数或文件路径的地址。
  const slug = input.trim().replace(/^https:\/\/github\.com\//i, '')
    .replace(/#readme$/i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  const valid = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[a-z\d_.-]{1,100}$/i;
  if (args.length > 2 || !valid.test(slug) || /\/\.{1,2}$/.test(slug)) {
    throw new Error('请复制仓库首页地址，例如 https://github.com/octocat/typewriter，不要使用文件地址。');
  }
  const scriptPath = path.join(__dirname, 'typewriter.user.js');
  const trialPath = path.join(__dirname, '试用.html');
  const script = fs.readFileSync(scriptPath, 'utf8');
  const readmeNames = ['README.md'];
  if (fs.existsSync(path.join(__dirname, 'README.en.md'))) readmeNames.push('README.en.md');
  const trial = fs.existsSync(trialPath) ? fs.readFileSync(trialPath, 'utf8') : '';
  const repoLine = /^  const GITHUB_REPO = '([^'\r\n]+)';$/m;
  const branchLine = /^  const GITHUB_BRANCH = '([^'\r\n]+)';$/m;
  const oldSlug = script.match(repoLine)?.[1];
  const oldBranch = script.match(branchLine)?.[1];
  if (!oldSlug || !oldBranch) throw new Error('没有找到脚本里的仓库或分支配置，未写入更改。');
  branch ??= oldBranch;
  if (!/^[\w-][\w.-]*$/.test(branch) || branch.includes('..') || /\.$|\.lock$/.test(branch)) {
    throw new Error('请填写简单的分支名，例如 main 或 master。');
  }

  const headerEnd = script.indexOf('// ==/UserScript==');
  if (headerEnd < 0) throw new Error('未找到完整的脚本头，未写入更改。');
  const metadata = script.slice(0, headerEnd);
  const version = metadata.match(/^\/\/ @version\s+(\S+)/m)?.[1];
  if (!version) throw new Error('缺少 @version，无法配置自动更新。');

  function links(repo, ref) {
    const base = `https://github.com/${repo}`;
    return {
      home: `${base}#readme`, issues: `${base}/issues`,
      raw: `https://raw.githubusercontent.com/${repo}/${ref}/typewriter.user.js`,
      zip: `${base}/archive/refs/heads/${ref}.zip`, quick: `${base}/blob/${ref}/QUICKSTART.md`,
    };
  }
  const old = links(oldSlug, oldBranch), next = links(slug, branch);
  // 不依赖标题或注释标记，不改用户调整过的链接文案、行序和正文。
  function retarget(text, keys) {
    for (const key of keys) {
      if (!text.includes(old[key])) throw new Error(`未找到原链接 ${old[key]}，未写入更改。`);
      text = text.replaceAll(old[key], next[key]);
    }
    return text;
  }
  const nextScript = retarget(metadata, ['home', 'issues', 'raw']) + script.slice(headerEnd)
    .replace(repoLine, `  const GITHUB_REPO = '${slug}';`)
    .replace(branchLine, `  const GITHUB_BRANCH = '${branch}';`);
  // 先核对两种语言的链接，再写文件。旧版说明可能没有 Issues 链接或版本徽章。
  const readmes = readmeNames.map(name => {
    const file = path.join(__dirname, name);
    const original = fs.readFileSync(file, 'utf8');
    let updated = retarget(original, ['raw', 'zip']).replaceAll(old.issues, next.issues);
    if (/^\d+(?:\.\d+)+$/.test(version)) {
      updated = updated.replace(/(https:\/\/img\.shields\.io\/badge\/Userscript-v)\d+(?:\.\d+)+(?=-)/g,
        (_, prefix) => prefix + version);
    }
    return { file, original, updated };
  });
  const nextTrial = trial && retarget(trial, ['quick', 'home']);

  if (nextScript !== script) fs.writeFileSync(scriptPath, nextScript, 'utf8');
  for (const { file, original, updated } of readmes) {
    if (updated !== original) fs.writeFileSync(file, updated, 'utf8');
  }
  if (nextTrial !== trial) fs.writeFileSync(trialPath, nextTrial, 'utf8');
  console.log(`已配置本地版本 ${version}，尚未上传。`);
  console.log(`发布到 ${slug} 的 ${branch} 分支根目录，包含 typewriter.user.js、${readmeNames.join('、')}、QUICKSTART.md、试用.html 和 imgs/。`);
  console.log(`使用说明  ${next.quick}`);
  console.log(`详细使用说明  ${next.home}`);
  console.log(`安装与更新  ${next.raw}`);
}

if (!args.length || args[0] === '--help') {
  console.log(usage);
} else {
  try {
    configure(...args);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
