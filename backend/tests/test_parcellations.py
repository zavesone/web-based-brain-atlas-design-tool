from app.parcellations import PARCELLATIONS, load_parcellation


def test_known_parcellation_counts():
    pd = load_parcellation("aparc")
    # lh has 35 (incl medial wall), rh has 34; total 69
    assert pd.n_regions == 69
    assert "lh" in pd.hemispheres
    assert "rh" in pd.hemispheres


def test_destrieux_counts():
    pd = load_parcellation("aparc.a2009s")
    assert pd.n_regions == 150  # 75 + 75


def test_parcellation_ids_unique():
    ids = [p.id for p in PARCELLATIONS]
    assert len(ids) == len(set(ids))