import { useState } from 'react';
import seed from '../../../knowledge-base/public/seed.json';
import { Icon } from '@/app/Icon';
import { Button, Input, Select } from '@/design-system';
import s from './LibraryPage.module.css';

const entries = seed.entries;
const categories = Array.from(new Set(entries.map(item => item.category)));
const filters = [{ value: '', label: '全部分类' }, ...categories.map(value => ({ value, label: value }))];
const authors = Array.from(new Set(entries.map(item => item.sourceAuthor))).join('、');
const pending = entries.filter(item => item.reviewStatus !== 'approved').length;

export function LibraryPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const terms = query.trim().toLowerCase().split(/\s+/);
  const visible = entries.filter(item => {
    if (category && item.category !== category) return false;
    const text = [item.title, item.officialTitle, item.category, item.sourceAuthor, ...item.tags].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });

  return <div className={s.page}>
    <header className={s.header}>
      <h1>知识库</h1>
      <p>排球教学视频来自 <span lang="ja">{authors}</span>。点击课程，在 YouTube 打开原视频。</p>
    </header>
    <div className={s.search} role="search">
      <Input type="search" aria-label="搜索课程" placeholder="搜索课程、动作或日文原题" value={query} onChange={event => setQuery(event.target.value)}/>
      <Select label="课程分类" options={filters} value={category} onChange={setCategory}/>
    </div>
    <div className={s.summary}>
      <strong role="status">{visible.length} 门课程</strong>
      <span>{pending} 条待审核 · 仅展示原视频链接，不用于动作评分或 AI 分析</span>
    </div>
    {visible.length === 0 ? <div className={s.empty}>
      <p>没有找到相关课程</p>
      <Button variant="secondary" onClick={() => {setQuery('');setCategory('');}}>清除筛选</Button>
    </div> : <ul>{visible.map(item =>
      <li key={item.id} data-testid="library-entry">
        <a className={s.course} href={item.locator} target="_blank" rel="noreferrer noopener">
          <span className={s.play}><Icon name="play" size={15}/></span>
          <div className={s.title}>
            <h2>{item.title}</h2>
            <span lang="ja">{item.officialTitle}</span>
          </div>
          <span className={s.category}>{item.category}</span>
          <span className={s.duration}>{item.durationText}</span>
          <span className={s.arrow}><Icon name="upRight" size={17}/><span className="sr-only">在新窗口打开 YouTube</span></span>
        </a>
      </li>)}
    </ul>}
    <p className={s.rights}>视频与字幕归原权利人所有。VANGLE 仅整理公开的课程信息，不缓存、转录或转载视频。收录链接不代表讲师认可本应用。</p>
  </div>;
}
