/**
 * Standalone development viewer for @notreda/components (Turkish UI).
 * It uses only the public API of the library and loads one component definition and one GLB at a time.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  ComponentLibrary, createFetchLoader, formatEngineeringValue, localize, MOUNTING_LABELS, PIN_TYPE_LABELS,
  resistorColorBands, statusLabel,
  type Capabilities, type CatalogEntry, type CategoryInfo, type ComponentDefinition, type ElectricalParameter,
} from '@notreda/components';

import { isWebGLAvailable, Viewer3D, type ViewerOptions } from './Viewer3D.js';

const LIBRARY_BASE = new URL('library/', document.baseURI).toString();
const query = new URLSearchParams(window.location.search);

const CAPABILITY_LABELS: Record<keyof Capabilities, string> = {
  visualModel: '3B görsel model',
  physicalMetadata: 'Fiziksel ölçü doğrulaması',
  electricalPins: 'Elektriksel pin doğrulaması',
  simulationModel: 'Benzetim modeli',
  schematicSymbol: 'Şematik sembol',
  pcbFootprint: 'PCB ayak izi',
};
const KIND_LABELS: Record<ElectricalParameter['kind'], string> = {
  configurable: 'Ayarlanabilir', rating: 'Sınır değer', characteristic: 'Karakteristik',
};
const SOURCE_LABELS: Record<ElectricalParameter['source'], string> = {
  'generic-default': 'Genel varsayılan', 'manufacturer-spec': 'Üretici verisi',
  'reference-cited': 'Atıf yapılan belgeden (doğrulanmadı)',
};
const VERIFICATION_LABELS: Record<string, string> = {
  'datasheet-read': 'Üretici belgesi doğrudan okundu',
  'web-crosscheck': 'Kaynakla çapraz doğrulandı', 'engineering-knowledge': 'Mühendislik bilgisi (doğrulama bekliyor)',
  'by-construction': 'Tasarım gereği', 'requires-validation': 'Doğrulama gerekli', 'nominal-generic': 'Genel nominal ölçü',
};

function statusClass(status: string): string {
  if (status === 'validated' || status === 'available') {
    return 'badge ok';
  }
  if (status === 'failed' || status === 'missing' || status === 'requires-validation') {
    return 'badge warn';
  }
  return 'badge neutral';
}

function formatNumber(value: number, digits = 2): string {
  return value.toLocaleString('tr-TR', { maximumFractionDigits: digits });
}

function formatParameter(parameter: ElectricalParameter): string {
  const value = parameter.default;
  if (typeof value === 'boolean') {
    return value ? 'Evet' : 'Hayır';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (parameter.unit && ['ohm', 'F', 'H', 'V', 'A', 'W', 'Hz', 's'].includes(parameter.unit)) {
    return formatEngineeringValue(value, parameter.unitSymbol);
  }
  return `${formatNumber(value, 6)} ${parameter.unitSymbol}`.trim();
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) {
    return '—';
  }
  return bytes >= 1024 * 1024 ? `${formatNumber(bytes / 1024 / 1024)} MB` : `${formatNumber(bytes / 1024, 1)} kB`;
}

export function App(): React.JSX.Element {
  const library = useMemo(() => new ComponentLibrary({ loader: createFetchLoader(LIBRARY_BASE) }), []);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(query.get('id'));
  const [definition, setDefinition] = useState<ComponentDefinition | null>(null);
  const [selectedPin, setSelectedPin] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState(0);
  const [loadInfo, setLoadInfo] = useState<{ loadMs: number; drawCalls: number; triangles: number } | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [options, setOptions] = useState<ViewerOptions>({
    showPins: true, showDirections: false, showBounds: true, lowQuality: query.get('low') === '1',
  });
  const webgl = useMemo(() => query.get('nogl') !== '1' && isWebGLAvailable(), []);

  useEffect(() => {
    library.load()
      .then(() => {
        setCategories(library.listCategories());
        setReady(true);
        setSelectedId((current) => current ?? library.list()[0]?.id ?? null);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [library]);

  useEffect(() => {
    if (!ready || !selectedId) {
      return undefined;
    }
    let cancelled = false;
    setDefinition(null);
    setSelectedPin(null);
    setLoadInfo(null);
    setModelError(null);
    library.getDefinition(selectedId)
      .then((loaded) => {
        if (!cancelled) {
          setDefinition(loaded);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [library, ready, selectedId]);

  const results: CatalogEntry[] = useMemo(() => {
    if (!ready) {
      return [];
    }
    return library.search(search, category ? { filter: { category } } : {}).map((result) => result.entry)
      .sort((a, b) => (search.trim() ? 0 : a.typeNumber - b.typeNumber));
  }, [library, ready, search, category]);

  const onLoaded = useCallback((info: { loadMs: number; drawCalls: number; triangles: number }) => setLoadInfo(info), []);
  const onModelError = useCallback((message: string) => setModelError(message), []);
  const toggle = (key: keyof ViewerOptions): void => setOptions((current) => ({ ...current, [key]: !current[key] }));

  if (error) {
    return <div className="fatal">Kütüphane yüklenemedi: {error}</div>;
  }
  const entry = selectedId && ready ? library.getEntry(selectedId) : undefined;
  const thumbnail = entry?.assets.thumbnail ? library.resolveAssetLocation(entry.id, 'thumbnail') : null;
  const pointCount = definition ? definition.pins.reduce((total, pin) => total + pin.connectionPoints.length, 0) : 0;

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="brand">
          <span className="brand-name">NOTREDA Labs</span>
          <span className="brand-sub">Bileşen Kütüphanesi · PC 3/5</span>
        </header>
        <input
          className="search" type="search" placeholder="Bileşen ara… (ör. direnç, NE555, sensör)" value={search}
          onChange={(event) => setSearch(event.target.value)} aria-label="Bileşen ara" />
        <nav className="categories" aria-label="Kategoriler">
          <button type="button" className={category === null ? 'active' : ''} onClick={() => setCategory(null)}>
            Tümü <span>{ready ? library.size : 0}</span>
          </button>
          {categories.map((item) => (
            <button type="button" key={item.id} className={category === item.id ? 'active' : ''} onClick={() => setCategory(item.id)}>
              {localize(item.names)} <span>{item.count}</span>
            </button>
          ))}
        </nav>
        <div className="result-count">{results.length} bileşen</div>
        <ul className="list">
          {results.map((item) => (
            <li key={item.id}>
              <button type="button" className={item.id === selectedId ? 'item active' : 'item'} onClick={() => setSelectedId(item.id)}>
                {item.assets.thumbnail
                  ? <img src={library.resolveAssetLocation(item.id, 'thumbnail')} alt="" loading="lazy" width={44} height={44} />
                  : <span className="no-thumb">—</span>}
                <span className="item-text">
                  <span className="item-name">{localize(item.names)}</span>
                  <span className="item-meta">#{item.typeNumber} · {item.variant.partNumber ?? item.id}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <main className="stage">
        <div className="toolbar">
          <strong>{entry ? localize(entry.names) : 'Bileşen seçin'}</strong>
          <span className="spacer" />
          <label><input type="checkbox" checked={options.showPins} onChange={() => toggle('showPins')} /> Pin işaretleri</label>
          <label><input type="checkbox" checked={options.showDirections} onChange={() => toggle('showDirections')} /> Bağlantı yönleri</label>
          <label><input type="checkbox" checked={options.showBounds} onChange={() => toggle('showBounds')} /> Sınır kutusu ve ızgara</label>
          <label><input type="checkbox" checked={options.lowQuality} onChange={() => toggle('lowQuality')} /> Düşük grafik kalitesi</label>
          <button type="button" onClick={() => setResetToken((value) => value + 1)}>Kamerayı sıfırla</button>
        </div>
        {definition && entry && webgl && !modelError ? (
          <Viewer3D
            modelUrl={library.resolveAssetLocation(entry.id, 'model')} definition={definition} options={options}
            selectedPinId={selectedPin} resetToken={resetToken} onLoaded={onLoaded} onError={onModelError} />
        ) : (
          <div className="fallback">
            {thumbnail ? <img src={thumbnail} alt={entry ? localize(entry.names) : ''} width={320} height={320} /> : null}
            <p>
              {!definition ? 'Bileşen yükleniyor…'
                : modelError ? `3B model yüklenemedi (${modelError}). Yalnızca metadata gösteriliyor.`
                : '3B önizleme kullanılamıyor (WebGL yok). Yalnızca metadata ve küçük resim gösteriliyor.'}
            </p>
          </div>
        )}
        <div className="hint">Sol tuş: döndür · Sağ tuş: kaydır · Tekerlek: yakınlaştır · Model birimi: metre (ölçüler mm olarak gösterilir)</div>
      </main>

      <section className="details">
        {definition && entry ? (
          <>
            <h2>{localize(definition.names)}</h2>
            <p className="english">{definition.names.en}</p>
            <p className="description">{definition.description.tr}</p>
            <dl className="facts">
              <dt>Kimlik</dt><dd><code>{definition.id}</code></dd>
              <dt>Üretici / parça</dt><dd>{definition.variant.manufacturer ?? '—'} · {definition.variant.partNumber ?? '—'}</dd>
              <dt>Kılıf</dt><dd>{definition.variant.package ?? '—'}{definition.variant.revision ? ` · ${definition.variant.revision}` : ''}</dd>
              <dt>Montaj</dt><dd>{localize(MOUNTING_LABELS[definition.mounting.type])}{definition.mounting.breadboardCompatible ? ' · breadboard uyumlu' : ''}</dd>
              <dt>Referans öneki</dt><dd>{definition.referenceDesignatorPrefix}</dd>
            </dl>
            {definition.mounting.placement.notesTr ? <p className="note">{definition.mounting.placement.notesTr}</p> : null}

            <h3>Fiziksel ölçüler</h3>
            <dl className="facts">
              <dt>Genişlik × yükseklik × derinlik</dt>
              <dd>{formatNumber(definition.physical.size.x)} × {formatNumber(definition.physical.size.y)} × {formatNumber(definition.physical.size.z)} mm</dd>
              <dt>Ölçü kaynağı</dt>
              <dd>{definition.physical.dimensionSource} · {VERIFICATION_LABELS[definition.physical.dimensionVerification] ?? definition.physical.dimensionVerification}</dd>
              {definition.mounting.pinPitchMm ? (<><dt>Pin aralığı</dt><dd>{formatNumber(definition.mounting.pinPitchMm)} mm</dd></>) : null}
              {definition.mounting.rowSpacingMm ? (<><dt>Sıra aralığı</dt><dd>{formatNumber(definition.mounting.rowSpacingMm)} mm</dd></>) : null}
            </dl>

            <h3>Pinler ve bağlantı noktaları <small>({definition.pins.length} pin · {pointCount} nokta)</small></h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>No</th><th>Ad</th><th>Tip</th><th>Konnektör</th><th>Konum (mm)</th></tr></thead>
                <tbody>
                  {definition.pins.slice(0, 140).map((pin) => {
                    const first = pin.connectionPoints[0];
                    return (
                      <tr key={pin.id} className={pin.id === selectedPin ? 'selected' : ''}
                        onClick={() => setSelectedPin(pin.id === selectedPin ? null : pin.id)}>
                        <td>{pin.number}</td>
                        <td title={pin.id}>{localize(pin.displayName)}</td>
                        <td>{localize(PIN_TYPE_LABELS[pin.electricalType])}</td>
                        <td>{first?.connector}{pin.connectionPoints.length > 1 ? ` ×${pin.connectionPoints.length}` : ''}</td>
                        <td>{first ? first.position.map((value) => formatNumber(value)).join(' · ') : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {definition.internalConnections.length > 0
              ? <p className="note">Gövde içi sürekli bağlantılar: {definition.internalConnections.map((group) => group.join(' = ')).join('; ')}</p>
              : null}

            <h3>Elektriksel parametreler</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Parametre</th><th>Değer</th><th>Tür</th><th>Kaynak</th></tr></thead>
                <tbody>
                  {definition.electrical.parameters.map((parameter) => (
                    <tr key={parameter.id} title={parameter.noteTr ?? undefined}>
                      <td>{localize(parameter.name)}</td>
                      <td>{formatParameter(parameter)}</td>
                      <td>{KIND_LABELS[parameter.kind]}</td>
                      <td>{SOURCE_LABELS[parameter.source]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {definition.id === 'resistor-axial' ? (
              <p className="bands">Renk bantları (1 kΩ, %5): {resistorColorBands(1000, 5).map((band) => (
                <span key={band.material} style={{ background: band.hex }} title={band.nameTr} />
              ))}</p>
            ) : null}

            <h3>Model istatistikleri</h3>
            <dl className="facts">
              <dt>Üçgen sayısı</dt><dd>{formatNumber(definition.modelStats.triangles, 0)}</dd>
              <dt>Malzeme / doku</dt><dd>{definition.modelStats.materials} / {definition.modelStats.textures}</dd>
              <dt>GLB boyutu</dt><dd>{formatBytes(definition.modelStats.glbBytes)}</dd>
              <dt>Üretim / dışa aktarım</dt><dd>{formatNumber(definition.modelStats.generationSeconds * 1000, 0)} ms / {formatNumber(definition.modelStats.exportSeconds * 1000, 0)} ms</dd>
              <dt>Bu oturumda yükleme</dt><dd>{loadInfo ? `${formatNumber(loadInfo.loadMs, 0)} ms · ${loadInfo.drawCalls} çizim çağrısı` : '—'}</dd>
            </dl>

            <h3>Doğrulama durumu</h3>
            <ul className="capabilities">
              {(Object.keys(CAPABILITY_LABELS) as (keyof Capabilities)[]).map((key) => (
                <li key={key}>
                  <span>{CAPABILITY_LABELS[key]}</span>
                  <span className={statusClass(definition.capabilities[key])}>{statusLabel(definition.capabilities[key])}</span>
                </li>
              ))}
              <li>
                <span>Pin eşlemesi kaynağı</span>
                <span className="badge neutral">{VERIFICATION_LABELS[definition.validation.pinMappingSource] ?? definition.validation.pinMappingSource}</span>
              </li>
            </ul>
            {definition.notes.tr.map((note) => <p className="note" key={note}>{note}</p>)}

            <h3>Teknik kaynaklar</h3>
            <ul className="references">
              {definition.references.map((reference) => (
                <li key={reference.title}>
                  {reference.title} — {reference.publisher}
                  <small> ({VERIFICATION_LABELS[reference.verification] ?? reference.verification})</small>
                </li>
              ))}
            </ul>
          </>
        ) : <p className="note">Soldaki listeden bir bileşen seçin.</p>}
      </section>
    </div>
  );
}
