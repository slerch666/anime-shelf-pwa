import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ExternalLink,
  Flashlight,
  ImagePlus,
  Plus,
  Search,
} from 'lucide-react';
import { BrowserCodeReader, BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import type {
  CalendarRelease,
  CollectionItem,
  ReleaseStatus,
} from '../types/models';
import {
  barcodesMatch,
  classifyBarcode,
  cleanBarcode,
} from '../utils/barcode';
import type { CollectionFormInitial } from './CollectionFormModal';

interface BarcodeScannerViewProps {
  releases: CalendarRelease[];
  collection: CollectionItem[];
  onSetCalendarStatus: (release: CalendarRelease, status: ReleaseStatus) => void;
  onOpenCustomModal: (initial: CollectionFormInitial) => void;
  onEditItem: (item: CollectionItem) => void;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string; format: string }>>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
}

export const BarcodeScannerView: React.FC<BarcodeScannerViewProps> = ({
  releases,
  collection,
  onSetCalendarStatus,
  onOpenCustomModal,
  onEditItem,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [scanning, setScanning] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [scannedCode, setScannedCode] = useState('');
  const [engineLabel, setEngineLabel] = useState('');

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // ignore
      }
      controlsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setScanning(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleDetectedCode = useCallback(
    (rawText: string) => {
      const digits = cleanBarcode(rawText);
      if (!digits || digits.length < 8) return;
      setScannedCode(digits);
      setManualInput(digits);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(45);
      }
      stopCamera();
    },
    [stopCamera]
  );

  const startCamera = async (overrideDeviceId?: string) => {
    setScannerError('');
    stopCamera();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setScannerError('Camera API unavailable in this browser. Use manual entry or image upload.');
      return;
    }

    try {
      const constraints: MediaStreamConstraints = {
        audio: false,
        video: overrideDeviceId
          ? { deviceId: { exact: overrideDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
        setTorchSupported(Boolean(caps.torch));
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setScanning(true);

      // Refresh available video input devices once permission is granted
      try {
        const list = await BrowserCodeReader.listVideoInputDevices();
        setDevices(list);
        const activeId = track?.getSettings().deviceId;
        if (!overrideDeviceId && activeId) {
          setSelectedDeviceId(activeId);
        }
      } catch {
        // ignore device enumeration errors
      }

      // Prefer native BarcodeDetector when available (Chromium / Android)
      const NativeDetector = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
        .BarcodeDetector;

      if (NativeDetector) {
        try {
          const detector = new NativeDetector({
            formats: ['upc_a', 'upc_e', 'ean_13', 'ean_8'],
          });
          setEngineLabel('Native BarcodeDetector');
          let lastAttempt = 0;

          const tick = async (ts: number) => {
            if (!videoRef.current || !streamRef.current) return;
            if (ts - lastAttempt > 140 && videoRef.current.readyState >= 2) {
              lastAttempt = ts;
              try {
                const hits = await detector.detect(videoRef.current);
                if (hits.length > 0 && hits[0].rawValue) {
                  handleDetectedCode(hits[0].rawValue);
                  return;
                }
              } catch {
                // continue loop
              }
            }
            rafRef.current = requestAnimationFrame(tick);
          };

          rafRef.current = requestAnimationFrame(tick);
          return;
        } catch {
          // fall through to ZXing
        }
      }

      // Fallback: @zxing/browser (Safari / iOS / Firefox)
      setEngineLabel('ZXing MultiFormat');
      const hints = new Map<DecodeHintType, unknown>();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.UPC_A,
        BarcodeFormat.EAN_13,
        BarcodeFormat.UPC_E,
        BarcodeFormat.EAN_8,
      ]);
      const reader = new BrowserMultiFormatReader(hints);
      const controls = await reader.decodeFromStream(
        stream,
        videoRef.current || undefined,
        (result) => {
          if (result) {
            handleDetectedCode(result.getText());
          }
        }
      );
      controlsRef.current = controls;
    } catch (err) {
      stopCamera();
      const message = err instanceof Error ? err.message : String(err);
      setScannerError(`Could not access camera: ${message}`);
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setScannerError('Flashlight toggle is not supported on this device.');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScannerError('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const hints = new Map<DecodeHintType, unknown>();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.UPC_A,
        BarcodeFormat.EAN_13,
        BarcodeFormat.UPC_E,
        BarcodeFormat.EAN_8,
      ]);
      const reader = new BrowserMultiFormatReader(hints);
      const result = await reader.decodeFromImageUrl(objectUrl);
      handleDetectedCode(result.getText());
    } catch {
      setScannerError('No UPC-A or EAN-13/JAN barcode could be read from that image.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = cleanBarcode(manualInput);
    if (!digits) return;
    setScannerError('');
    setScannedCode(digits);
  };

  const classification = useMemo(() => classifyBarcode(scannedCode), [scannedCode]);

  const collectionMatches = useMemo(() => {
    if (!scannedCode) return [];
    return collection.filter(
      (item) => !item.deleted && item.upc && barcodesMatch(item.upc, scannedCode)
    );
  }, [collection, scannedCode]);

  const calendarMatches = useMemo(() => {
    if (!scannedCode) return [];
    return releases.filter((rel) => rel.upc && barcodesMatch(rel.upc, scannedCode));
  }, [releases, scannedCode]);

  return (
    <section aria-labelledby="scanner-heading">
      <div className="page-header">
        <div>
          <h1 id="scanner-heading">Barcode Scanner</h1>
          <p className="page-subtitle">
            Scan US UPC-A (12-digit), UK EAN-13, or Japanese JAN (45 / 49) codes to check ownership or quick-add discs.
          </p>
        </div>
      </div>

      <div className="scanner-layout">
        <div className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="viewfinder-box">
            <video
              ref={videoRef}
              className="viewfinder-video"
              playsInline
              muted
              autoPlay
            />
            {scanning && (
              <>
                <div className="viewfinder-reticle" />
                <div className="viewfinder-laser" />
              </>
            )}
            {!scanning && (
              <div style={{ position: 'absolute', textAlign: 'center', color: '#cfd6e4', padding: 20 }}>
                <Camera size={38} style={{ opacity: 0.75, marginBottom: 8 }} />
                <div style={{ fontWeight: 600 }}>Camera Preview Inactive</div>
                <div style={{ fontSize: '0.82rem', opacity: 0.8 }}>
                  Tap Start Camera, upload a photo, or type a UPC / JAN code below.
                </div>
              </div>
            )}
          </div>

          {scannerError && <div className="banner warn" style={{ marginBottom: 0 }}>{scannerError}</div>}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {!scanning ? (
              <button type="button" className="btn btn-primary" onClick={() => startCamera()}>
                <Camera size={16} />
                Start Camera
              </button>
            ) : (
              <button type="button" className="btn btn-danger" onClick={stopCamera}>
                <CameraOff size={16} />
                Stop Camera
              </button>
            )}

            {scanning && torchSupported && (
              <button type="button" className="btn" onClick={toggleTorch}>
                <Flashlight size={15} />
                {torchOn ? 'Torch Off' : 'Torch On'}
              </button>
            )}

            <label className="btn" style={{ margin: 0 }}>
              <ImagePlus size={15} />
              Scan Photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={handleImageUpload}
              />
            </label>

            {devices.length > 1 && (
              <select
                aria-label="Select camera"
                className="select"
                style={{ width: 'auto', flex: '1 1 160px' }}
                value={selectedDeviceId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedDeviceId(id);
                  if (scanning) startCamera(id);
                }}
              >
                {devices.map((d, idx) => (
                  <option key={d.deviceId || idx} value={d.deviceId}>
                    {d.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            )}
          </div>

          {engineLabel && scanning && (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Active decoder: {engineLabel} · Scanning UPC-A &amp; EAN-13 / JAN
            </div>
          )}

          <form onSubmit={handleManualLookup} style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="input mono"
              placeholder="Enter UPC-A or JAN (e.g. 826663181586 or 4988008...)"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              inputMode="numeric"
              aria-label="Manual barcode entry"
            />
            <button type="submit" className="btn btn-primary">
              <Search size={15} />
              Lookup
            </button>
          </form>
        </div>

        <div className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2>Lookup Result</h2>

          {!scannedCode ? (
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              <p>Scan any anime physical release barcode to immediately see:</p>
              <ul className="checklist" style={{ marginTop: 10 }}>
                <li>Whether it is already in <strong>My Collection</strong></li>
                <li>Matching release details in your <strong>Calendar feed</strong></li>
                <li>Automatic <code>JAN 45/49</code> (Japan) &amp; <code>UPC-A</code> region detection</li>
                <li>1-tap Quick Add for Japanese imports or non-scraped discs</li>
              </ul>
            </div>
          ) : (
            <>
              <div className="panel" style={{ padding: '12px 14px', background: 'var(--bg-subtle)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span className="mono" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                    {classification.digits}
                  </span>
                  <div className="tags-row">
                    <span className="tag">{classification.type}</span>
                    <span className="tag tag-region">Region {classification.region}</span>
                    {classification.validChecksum === true && (
                      <span className="tag" style={{ color: 'var(--status-owned)' }}>
                        Valid Check Digit
                      </span>
                    )}
                    {classification.validChecksum === false && (
                      <span className="tag" style={{ color: 'var(--warn)' }}>
                        Checksum Warning
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {collectionMatches.length > 0 && (
                <div className="banner success" style={{ marginBottom: 0 }}>
                  <div>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CheckCircle2 size={16} />
                      Already in Your Collection ({collectionMatches[0].status})
                    </div>
                    <div style={{ fontSize: '0.85rem', marginTop: 2 }}>
                      {collectionMatches[0].title} · {collectionMatches[0].format} ({collectionMatches[0].region})
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onEditItem(collectionMatches[0])}
                  >
                    Edit Item
                  </button>
                </div>
              )}

              {calendarMatches.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Matched {calendarMatches.length} Calendar Release{calendarMatches.length > 1 ? 's' : ''}
                  </div>
                  {calendarMatches.map((rel) => (
                    <div key={rel.id} className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>{rel.title}</div>
                        <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                          {rel.distributor} · {rel.format} · Region {rel.region}
                          {!rel.isUndated ? ` · ${rel.date}` : ''}
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => onSetCalendarStatus(rel, 'owned')}
                        >
                          Mark Owned
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            onOpenCustomModal({
                              source: 'scan',
                              status: 'owned',
                              calendarId: rel.id,
                              seriesKey: rel.seriesKey,
                              title: rel.title,
                              distributor: rel.distributor,
                              format: rel.format,
                              edition: rel.edition,
                              region: rel.region,
                              upc: classification.digits,
                              catalog: rel.catalog,
                              releaseDate: rel.isUndated ? '' : rel.date,
                              storeUrl: rel.link,
                              currency: classification.currency,
                              isLiveAction: rel.isLiveAction,
                            })
                          }
                        >
                          Owned + Purchase Info
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onSetCalendarStatus(rel, 'wishlist')}
                        >
                          Wishlist
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontWeight: 600 }}>Not found in local Calendar feed</div>
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    This is common for Japanese imports (JAN {classification.type === 'JAN (Japan)' ? '45/49' : ''}), older OOP releases, or retailer exclusives.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        onOpenCustomModal({
                          source: 'scan',
                          status: 'owned',
                          upc: classification.digits,
                          region: classification.region,
                          currency: classification.currency,
                          format: 'Blu-ray',
                          edition: classification.region === 'JP' ? 'JP Import' : '',
                        })
                      }
                    >
                      <Plus size={15} />
                      Quick-Add Custom Release
                    </button>
                    <a
                      className="btn btn-sm"
                      href={`https://www.blu-ray.com/search/?quicksearch=1&quicksearch_keyword=${encodeURIComponent(classification.digits)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Blu-ray.com <ExternalLink size={12} />
                    </a>
                    <a
                      className="btn btn-sm"
                      href={`https://www.cdjapan.co.jp/searchuni?term.media_format=&q=${encodeURIComponent(classification.digits)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      CDJapan <ExternalLink size={12} />
                    </a>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
};
