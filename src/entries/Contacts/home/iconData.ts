/**
 * @fileoverview The icons of the Home tab (24 px line icons of the approved mockup) as data;
 * the Icon component renders them as SVG elements, never as markup strings.
 * @module Contacts/home/iconData
 */

/** One drawn shape of an icon */
export interface IconShape {
  tag: 'path' | 'circle' | 'rect';
  [attribute: string]: string;
}

/** Icon name to its shapes */
export const ICON_SHAPES: Record<string, IconShape[]> = {
  "spark": [
    {
      "tag": "path",
      "d": "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"
    },
    {
      "tag": "path",
      "d": "M19 3v4M17 5h4"
    }
  ],
  "mic": [
    {
      "tag": "rect",
      "x": "9",
      "y": "3",
      "width": "6",
      "height": "11",
      "rx": "3"
    },
    {
      "tag": "path",
      "d": "M5 11a7 7 0 0 0 14 0M12 18v3"
    }
  ],
  "send": [
    {
      "tag": "path",
      "d": "M22 2L11 13M22 2l-7 20-4-9-9-4z"
    }
  ],
  "drop": [
    {
      "tag": "path",
      "d": "M12 3c3 4 6 6.5 6 10.5a6 6 0 0 1-12 0C6 9.5 9 7 12 3z"
    },
    {
      "tag": "path",
      "d": "M12 17a2.5 2.5 0 0 1-2.5-2.5"
    }
  ],
  "tv": [
    {
      "tag": "rect",
      "x": "3",
      "y": "5",
      "width": "18",
      "height": "12",
      "rx": "2"
    },
    {
      "tag": "path",
      "d": "M8 21h8M12 17v4"
    }
  ],
  "box": [
    {
      "tag": "path",
      "d": "M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
    },
    {
      "tag": "path",
      "d": "M7 12h4M7 20h10"
    }
  ],
  "wifi": [
    {
      "tag": "path",
      "d": "M3 9.5a13 13 0 0 1 18 0M6 13a8.5 8.5 0 0 1 12 0M9 16.5a4 4 0 0 1 6 0"
    },
    {
      "tag": "path",
      "d": "M12 20h.01",
      "strokeWidth": "3"
    }
  ],
  "speaker": [
    {
      "tag": "rect",
      "x": "6.5",
      "y": "2.5",
      "width": "11",
      "height": "19",
      "rx": "3"
    },
    {
      "tag": "circle",
      "cx": "12",
      "cy": "15",
      "r": "3"
    },
    {
      "tag": "path",
      "d": "M12 7h.01",
      "strokeWidth": "3"
    }
  ],
  "printer": [
    {
      "tag": "path",
      "d": "M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"
    },
    {
      "tag": "path",
      "d": "M7 14h10v7H7z"
    }
  ],
  "vac": [
    {
      "tag": "circle",
      "cx": "12",
      "cy": "12",
      "r": "9"
    },
    {
      "tag": "circle",
      "cx": "12",
      "cy": "12",
      "r": "3"
    },
    {
      "tag": "path",
      "d": "M12 3v3M4.5 8l2.6 1.5"
    }
  ],
  "cloud": [
    {
      "tag": "path",
      "d": "M7 19a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6-1.2A4.6 4.6 0 0 1 17 19z"
    }
  ],
  "sunset": [
    {
      "tag": "path",
      "d": "M3 18h18M7 18a5 5 0 0 1 10 0M12 6v4M5 11l1.5 1.5M19 11l-1.5 1.5M9 5l3 3 3-3"
    }
  ],
  "x": [
    {
      "tag": "path",
      "d": "M6 6l12 12M18 6L6 18"
    }
  ],
  "power": [
    {
      "tag": "path",
      "d": "M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"
    }
  ],
  "play": [
    {
      "tag": "path",
      "d": "M8 5l11 7-11 7z",
      "fill": "currentColor"
    }
  ],
  "pause": [
    {
      "tag": "path",
      "d": "M8 5v14M16 5v14",
      "strokeWidth": "3"
    }
  ],
  "vol": [
    {
      "tag": "path",
      "d": "M4 9v6h4l5 4V5L8 9z"
    },
    {
      "tag": "path",
      "d": "M16.5 8.5a5 5 0 0 1 0 7"
    }
  ],
  "chev": [
    {
      "tag": "path",
      "d": "M9 6l6 6-6 6"
    }
  ],
  "check": [
    {
      "tag": "path",
      "d": "M5 12.5l4.5 4.5L19 7"
    }
  ],
  "alert": [
    {
      "tag": "path",
      "d": "M12 4l9 16H3z"
    },
    {
      "tag": "path",
      "d": "M12 10v4M12 17h.01"
    }
  ],
  "moon": [
    {
      "tag": "path",
      "d": "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"
    }
  ],
  "sun": [
    {
      "tag": "circle",
      "cx": "12",
      "cy": "12",
      "r": "4"
    },
    {
      "tag": "path",
      "d": "M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"
    }
  ],
  "globe": [
    {
      "tag": "circle",
      "cx": "12",
      "cy": "12",
      "r": "9"
    },
    {
      "tag": "path",
      "d": "M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"
    }
  ],
  "shield": [
    {
      "tag": "path",
      "d": "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"
    },
    {
      "tag": "path",
      "d": "M9 12l2.2 2.2L15 10"
    }
  ],
  "user": [
    {
      "tag": "circle",
      "cx": "12",
      "cy": "8",
      "r": "4"
    },
    {
      "tag": "path",
      "d": "M4 21a8 8 0 0 1 16 0"
    }
  ],
  "bolt": [
    {
      "tag": "path",
      "d": "M13 2L4 14h7l-1 8 9-12h-7z"
    }
  ],
  "chip": [
    {
      "tag": "rect",
      "x": "6",
      "y": "6",
      "width": "12",
      "height": "12",
      "rx": "2"
    },
    {
      "tag": "path",
      "d": "M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"
    }
  ],
  "arrow": [
    {
      "tag": "path",
      "d": "M12 19V5M6 11l6-6 6 6"
    }
  ],
  "back": [
    {
      "tag": "path",
      "d": "M10 6l-6 6 6 6M4 12h14a3 3 0 0 1 3 3v2"
    }
  ],
  "home": [
    {
      "tag": "path",
      "d": "M4 11l8-7 8 7v9H4z"
    }
  ],
  "link": [
    {
      "tag": "path",
      "d": "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
    }
  ],
  "battery": [
    {
      "tag": "rect",
      "x": "3",
      "y": "7",
      "width": "16",
      "height": "10",
      "rx": "2"
    },
    {
      "tag": "path",
      "d": "M21 11v2"
    }
  ],
  "clock": [
    {
      "tag": "circle",
      "cx": "12",
      "cy": "12",
      "r": "9"
    },
    {
      "tag": "path",
      "d": "M12 7v5l3 2"
    }
  ]
};
