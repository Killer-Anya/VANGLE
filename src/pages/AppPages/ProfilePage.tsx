import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import type { Athlete } from '@/types/domain';
import { useSettings } from '@/state/SettingsContext';
import { listSummaries, putStoredSettings, storageEstimate } from '@/storage/db';
import { formatBytes } from '@/features/video/videoUtils';
import { AthleteSelector, Button, ErrorState, useToast } from '@/design-system';
import s from './SettingsPage.module.css';

export function ProfilePage() {
  const { settings, loaded, replaceSettings } = useSettings();
  const { toast } = useToast();
  const [athlete, setAthlete] = useState<Athlete>({
    id: 'local-default', name: '', hand: 'right', position: '', level: 'unknown',
  });
  const [saving, setSaving] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [usage, setUsage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setAthlete({ id: 'local-default', name: settings.defaultAthleteName, hand: settings.defaultHand,
      level: settings.defaultAthleteLevel, position: settings.defaultAthletePosition });
  }, [settings.defaultAthleteName, settings.defaultHand, settings.defaultAthleteLevel, settings.defaultAthletePosition]);
  useEffect(() => {
    listSummaries((project) => project.id).then(items => setCount(items.length)).catch(() => setError('无法读取训练记录。'));
    storageEstimate().then(value => { if (value) setUsage(formatBytes(value.usage)); }).catch(() => setUsage(null));
  }, []);
  const save = async () => {
    if (!loaded || saving) return;
    setSaving(true);
    try {
      const next = { ...settings, defaultAthleteName: athlete.name.trim(), defaultHand: athlete.hand,
        defaultAthleteLevel: athlete.level, defaultAthletePosition: athlete.position.trim() };
      await putStoredSettings(next);
      replaceSettings(next);
      toast('已保存本机资料。', 'success');
    } catch { toast('保存失败，请检查浏览器的存储空间。', 'error'); }
    finally { setSaving(false); }
  };
  return <div className={s.page}>
    <header>
      <h1>本机资料</h1>
      <nav className={s.shortcuts} aria-label="相关页面"><Link to="/app/settings"><Icon name="left" size={17}/>返回设置</Link></nav>
    </header>
    <div className={s.content}>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <fieldset disabled={!loaded || saving} className={s.section}>
          <legend>运动员资料</legend>
          <p>新建分析时自动带入，已有记录保持不变。</p>
          <AthleteSelector value={athlete} onChange={setAthlete}/>
          <div className={s.row}>
            <Button type="submit" loading={saving}>保存资料</Button>
            <Link className={s.link} to="/">开始分析<Icon name="right" size={15}/></Link>
          </div>
        </fieldset>
      </form>
      <section className={s.section}>
        <h2>本机数据</h2>
        {error && <ErrorState message={error}/>}
        <div className={s.row}>
          <Link className={s.link} to="/app/projects"><Icon name="review" size={17}/>训练回顾</Link>
          <small>{count === null ? '—' : count + ' 条记录'}{usage && ' · 浏览器已用 ' + usage}</small>
        </div>
        <p>资料和训练记录仅保存在当前浏览器。可在<Link to="/app/settings">设置</Link>查看存储用量、设备支持和清理选项。</p>
      </section>
    </div>
  </div>;
}
