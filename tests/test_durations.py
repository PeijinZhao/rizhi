import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from rizhi import durations as dur, weread, server


class DurationTests(unittest.TestCase):
    def test_known_and_unknown(self):
        for val in ('', 'NaN小时NaN分钟', '1小时NaN分钟', None, '3400'):
            self.assertIsNone(dur.seconds(val))
        for n in [0, 1, 60, 3659, 239000]:
            self.assertEqual(dur.seconds(dur.pretty(n)), n)
        self.assertEqual(dur.seconds('1 小时 2 分钟'), 3720)

    def test_progress_variants(self):
        for p in [{'book':{'readingTime':3640}}, {'recordReadingTime':'3640'},
                  {'book':{'readingTime':3640,'recordReadingTime':0}}]:
            self.assertEqual(dur.progress_seconds(p),3640)
            md,_=weread.render_book({'title':'demo','bookId':'s'}, {}, [], [], [], p)
            self.assertIn('readingTime: 1小时0分钟40秒', md)
        self.assertIsNone(dur.progress_seconds({'book':{'readingTime':'NaN'}}))

    def test_backup_only_for_missing(self):
        b={'book_id':'123','reading_time':None}
        cache={'123':{'seconds':999,'source':'backup'}}
        self.assertEqual(dur.resolve(b,cache),(999,'历史备份'))
        b['reading_time']='3小时12分钟'
        self.assertEqual(dur.resolve(b,cache),(11520,'笔记'))
        cache['123']={'seconds':11800,'source':'progress'}
        self.assertEqual(dur.resolve(b,cache),(11800,'微信进度'))

    def test_progress_only_job(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)
            cfg=SimpleNamespace(books=path/'books.jsonl',is_sample=False,file=lambda s:path/s)
            original='\n'.join(json.dumps({'book_id':str(i),'title':'t'}) for i in range(3))
            cfg.books.write_text(original)
            dur.persist(path/'reading_times.json',{'0':{'source':'backup','seconds':200}})
            job=server._new_job('times',[('fetch','f'),('app','a')])
            with patch.object(server,'CFG',cfg),patch.object(server,'build_app') as build, \
                    patch.object(weread,'current_key',return_value=('wrk-test','saved')), \
                    patch.object(weread,'_gateway',side_effect=[{'book':{'readingTime':0}},{},
                        {'book':{'readingTime':125}},{},{}]),patch.object(weread.time,'sleep'):
                server._pipeline(job,True,False)
                self.assertEqual(job['status'],'done')
                build.assert_called_once()
            cache=dur.load(path/'reading_times.json')
            self.assertEqual(cache['0']['seconds'],200)
            self.assertEqual(cache['1']['seconds'],125)
            self.assertNotIn('2',cache)
            self.assertEqual(original,cfg.books.read_text())

