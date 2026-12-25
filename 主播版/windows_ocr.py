"""Local, CPU-only OCR for the Windows build. Returns normalized screen rectangles."""
import threading
from functools import lru_cache

_lock = threading.Lock()

@lru_cache(maxsize=1)
def engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=3, inter_op_num_threads=1, use_cls=False)

def read_boxes(files):
    import cv2
    import numpy as np
    result = []
    for path in files:
        # Decode bytes rather than passing non-ASCII Windows paths to OpenCV.
        frame = cv2.imdecode(np.frombuffer(path.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError('读取画面失败。')
        h, w = frame.shape[:2]
        with _lock:
            items, _ = engine()(frame, use_cls=False)
        boxes = []
        for corners, text, confidence in items or []:
            x, y = zip(*corners)
            boxes.append(dict(s=text.strip(), x=min(x)/w, y=min(y)/h,
                              w=(max(x)-min(x))/w, h=(max(y)-min(y))/h,
                              confidence=float(confidence)))
        result.append(boxes)
    return result
