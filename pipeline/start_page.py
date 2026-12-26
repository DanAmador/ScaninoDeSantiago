"""Starts the progress page together with the studio, the Camino site with its review mode. See progress.py."""
import os, runpy
here = os.path.dirname(os.path.abspath(__file__))
studio = os.path.join(os.path.expanduser('~'), 'Videos', 'Camino', '_work', 'studio')
os.environ.setdefault('CAMINO_SITE', os.path.join(studio, 'site', '.studio'))
os.environ.setdefault('CAMINO_WALK', os.path.join(studio, 'site', 'dist'))
os.environ.setdefault('CAMINO_FITS', os.path.join(studio, 'pipeline'))
os.environ.setdefault('CAMINO_SIMPLE', os.path.join(studio, 'pipeline', 'simple.json'))
os.environ.setdefault('CAMINO_GROUND', os.path.join(studio, 'site', 'scripts', 'ground.mjs'))
runpy.run_path(os.path.join(here, 'progress.py'), run_name='__main__')
