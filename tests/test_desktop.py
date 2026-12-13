import http.client
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import urlsplit


class DesktopLifecycle(unittest.TestCase):
    def test_private_loopback_and_parent_shutdown(self):
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as folder:
            with subprocess.Popen([sys.executable, '-E','-s','-B','-u',str(root/'server.py'),
                                   '--port','0','--desktop-data',folder,'--demo'],
                                  cwd=root,env=dict(os.environ,BMS_SESSION='test-only'),
                                  stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
                try:
                    line=proc.stdout.readline().decode()
                    self.assertIn('BMS Lab is ready at',line)
                    port=urlsplit(line.split()[5]).port
                    self.assertTrue(port)
                    def request(path,headers):
                        con=http.client.HTTPConnection('127.0.0.1',port,timeout=4)
                        try:
                            con.request('GET',path,headers=headers)
                            r=con.getresponse()
                            return r.status,r.read()
                        finally:
                            con.close()
                    auth={'X-Lab-Session':'test-only'}
                    self.assertEqual(request('/api/state',{})[0],403)
                    self.assertEqual(request('/api/state',dict(auth,Origin='https://example.com'))[0],403)
                    self.assertIn(b'data-runtime="python"',request('/',auth)[1])
                    self.assertTrue(json.loads(request('/api/project-check',auth)[1])['passed'])
                    self.assertEqual(json.loads(request('/api/state',auth)[1])['report']['trees'],100)
                finally:
                    proc.stdin.close()
                    try: proc.wait(timeout=6)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        raise
                self.assertEqual(proc.returncode,0)
