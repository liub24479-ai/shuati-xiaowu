#!/usr/bin/env python3
import pathlib
import shutil

root = pathlib.Path(__file__).resolve().parent
src = root / 'src'
out_dir = root / 'dist'
out_dir.mkdir(exist_ok=True)

template = (src / 'index.template.html').read_text(encoding='utf-8')
css = (src / 'style.css').read_text(encoding='utf-8')
parser = (src / 'parser.js').read_text(encoding='utf-8')
ui = (src / 'ui.js').read_text(encoding='utf-8')

html = template.replace('/*__STYLE__*/', css)
html = html.replace('/*__PARSER__*/', parser)
html = html.replace('/*__UI__*/', ui)

normal = html.replace('<!--__SHARE_SCRIPT__-->', '')
(out_dir / 'index.html').write_text(normal, encoding='utf-8')
(out_dir / '刷题.html').write_text(normal, encoding='utf-8')

# 同时复制一份到工作区根目录，方便直接打开
(root.parent / '刷题.html').write_text(normal, encoding='utf-8')

print('built:', out_dir / 'index.html', len(normal.encode('utf-8')), 'bytes')
