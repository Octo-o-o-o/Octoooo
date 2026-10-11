import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('retention', Path(__file__).with_name('retention.py'))
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)

class RetentionTest(unittest.TestCase):
    def test_old_disposable_stopped_container_and_foreign_exclusion(self):
        images = [dict(Id='sha256:owned', Created='2020-01-01T00:00:00Z', Size=123,
                       RepoTags=['anyvia-avatar-decoder:old'], Config={'Labels': {
                           'io.octoooo.project': 'Octoooo', 'io.octoooo.component': 'avatar-decoder',
                           'io.octoooo.retention': 'disposable'}}),
                  dict(Id='sha256:foreign', Config={})]
        def fake(*args):
            if args[:2] == ('image', 'ls'): return 'sha256:owned\nsha256:foreign\n'
            if args[:2] == ('image', 'inspect'): return json.dumps(images)
            if args[:2] == ('container', 'ls'): return 'stopped-id\n'
            if args[:2] == ('container', 'inspect'): return 'sha256:owned\n'
            if args == ('context', 'show'): return 'test\n'
            self.fail(f'Unexpected Docker operation: {args}')
        with patch.object(r, 'docker', side_effect=fake):
            result = r.inventory()
        self.assertEqual(result['candidate_count'], 0)
        self.assertEqual(result['images'][0]['status'], 'KEEP')
        self.assertEqual(result['images'][0]['container_ids'], ['stopped-id'])
        self.assertEqual(result['excluded_unknown_or_other_image_count'], 1)

    def test_docker_failure_is_not_empty_success(self):
        with patch.object(r, 'docker', side_effect=RuntimeError('unavailable')):
            with self.assertRaises(RuntimeError): r.inventory()

if __name__ == '__main__': unittest.main()
