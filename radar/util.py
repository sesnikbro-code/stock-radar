"""Small shared helpers and data containers."""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import date

import pandas as pd


def clip(x, lo=-1.0, hi=1.0) -> float:
    try:
        x = float(x)
    except (TypeError, ValueError):
        return 0.0
    if math.isnan(x):
        return 0.0
    return max(lo, min(hi, x))


def num(x, default=None):
    try:
        v = float(x)
        return default if math.isnan(v) or math.isinf(v) else v
    except (TypeError, ValueError):
        return default


def money_he(v: float | None) -> str:
    if v is None:
        return "-"
    a = abs(v)
    if a >= 1e9:
        s = f"{a / 1e9:.1f} מיליארד $"
    elif a >= 1e6:
        s = f"{a / 1e6:.1f} מיליון $"
    elif a >= 1e3:
        s = f"{a / 1e3:.0f} אלף $"
    else:
        s = f"{a:.0f} $"
    return ("-" if v < 0 else "") + s


def pct(v: float | None, digits: int = 0, sign: bool = False) -> str:
    if v is None:
        return "-"
    fmt = f"{{:{'+' if sign else ''}.{digits}%}}"
    out = fmt.format(v)
    # LRM keeps "+12%" / "-12%" readable inside right-to-left Hebrew text
    return "\u200e" + out if out[:1] in "+-" else out


_GOOD = re.compile(r"^עלתה |^קפצה |עקף את תחזית|לפחות כפול מתחזית|חדשות חיוביות|בדרך כלל חיובי|סימן לצבירה|בשיא של 52|^קרובה לשיא|מגמה עולה|"
                   r"מעלים תחזיות|הימור על עלייה|תומך ב|^שודרגה ")
_BAD = re.compile(r"^ירדה |פספס את תחזית|מתחת לתחזית|חדשות שליליות|בדרך כלל שלילי|לחץ מכירות|^רחוקה |מגמה חלשה|התחזיות יורדות|הימור על ירידה|"
                  r"לוחץ על|מכירות לא מתוכננות|לא נרשמו קניות|עימות צבאי")
_COUNTS = re.compile(r"(\d+) (?:עדכוני תחזית כלפי מעלה|שדרוגים/העלאות יעד) ו־(\d+)")


def reason_side(text: str) -> int:
    """Is this sentence for the stock (1), against it (-1), or does it depend on its signal (0)? One signal can say two
    opposite things: 'the forecast fell 3%' and '7 forecasts up, 3 down' come together, and only one of them is good."""
    m = re.match(r"^תחזית הרווח .*?(עלתה|ירדה) ", text)
    if m:
        return 1 if m.group(1) == "עלתה" else -1
    m = _COUNTS.search(text)
    if m:
        up, down = int(m.group(1)), int(m.group(2))
        return (up > down) - (up < down)
    m = re.match(r"^מחיר היעד הממוצע .*\(\u200e?([+-])", text)
    if m:
        return 1 if m.group(1) == "+" else -1
    if "פחות מ־S&P" in text:
        return 0
    return -1 if _BAD.search(text) else 1 if _GOOD.search(text) else 0


@dataclass
class SignalResult:
    name: str
    score: float = 0.0          # -1 (bearish) .. +1 (bullish)
    conf: float = 0.0           # 0 = no data / ignore, 1 = full confidence
    reasons: list[str] = field(default_factory=list)
    risk_add: float = 0.0       # points added to the 0-100 risk score
    risk_reasons: list[str] = field(default_factory=list)
    data: dict = field(default_factory=dict)


@dataclass
class TickerData:
    ticker: str
    name: str
    cik: int | None
    price: float
    tech: dict                      # technical features + cross-sectional scores at the scan date
    prices: pd.DataFrame            # OHLCV history for this ticker
    info: dict = field(default_factory=dict)
    details: dict = field(default_factory=dict)
    insider_rows: list[dict] = field(default_factory=list)
    insider_rows_long: list[dict] | None = None  # 15 months, only fetched when someone bought (first-buy check)
    sic: str | None = None                        # SEC industry code
    insider_source: str = ""
    gov: dict | None = None
    news: list[dict] = field(default_factory=list)
    beta: float | None = None
    options_history: list[float] = field(default_factory=list)
    earnings: pd.DataFrame | None = None   # past quarterly reports: date, surprise
    filings: list[dict] | None = None      # the company's SEC filings (None = not checked)


@dataclass
class MarketContext:
    asof: date
    regime: dict
    themes: dict
    countries: dict
    firm_accuracy: dict
    spy_close: pd.Series
    is_demo: bool = False


SECTOR_HE = {
    "Technology": "טכנולוגיה", "Healthcare": "בריאות", "Financial Services": "פיננסים", "Industrials": "תעשייה",
    "Consumer Cyclical": "צריכה מחזורית", "Consumer Defensive": "צריכה בסיסית", "Energy": "אנרגיה",
    "Basic Materials": "חומרי גלם", "Real Estate": "נדל\"ן", "Utilities": "תשתיות", "Communication Services": "תקשורת",
}
INDUSTRY_HE = {
    "Aerospace & Defense": "ביטחון ותעופה", "Semiconductors": "שבבים", "Semiconductor Equipment & Materials": "ציוד לשבבים",
    "Software - Infrastructure": "תוכנת תשתית", "Software - Application": "תוכנה יישומית", "Biotechnology": "ביוטכנולוגיה",
    "Drug Manufacturers - General": "תרופות", "Drug Manufacturers - Specialty & Generic": "תרופות גנריות",
    "Medical Devices": "מכשור רפואי", "Diagnostics & Research": "אבחון ומחקר", "Oil & Gas E&P": "חיפושי נפט וגז",
    "Oil & Gas Integrated": "נפט וגז משולב", "Oil & Gas Midstream": "הולכת נפט וגז", "Oil & Gas Refining & Marketing": "זיקוק נפט",
    "Oil & Gas Equipment & Services": "שירותי נפט וגז", "Marine Shipping": "ספנות", "Gold": "זהב",
    "Other Precious Metals & Mining": "מתכות יקרות", "Agricultural Inputs": "דשנים וחקלאות", "Airlines": "תעופה אזרחית",
    "Specialty Retail": "קמעונאות", "Internet Retail": "מסחר מקוון", "Banks - Regional": "בנקים אזוריים",
    "Banks - Diversified": "בנקים", "Internet Content & Information": "אינטרנט ותוכן", "Steel": "פלדה",
    "Auto Manufacturers": "יצרניות רכב", "Auto Parts": "חלקי רכב", "Solar": "אנרגיה סולארית", "Uranium": "אורניום",
    "Utilities - Regulated Electric": "חשמל", "Electrical Equipment & Parts": "ציוד חשמלי",
    "Specialty Industrial Machinery": "מכונות תעשייתיות", "Communication Equipment": "ציוד תקשורת",
    "Computer Hardware": "חומרת מחשבים", "Information Technology Services": "שירותי מחשוב",
    "Electronic Components": "רכיבים אלקטרוניים", "Scientific & Technical Instruments": "מכשור מדעי",
    "Capital Markets": "שוק ההון", "Asset Management": "ניהול נכסים", "Insurance - Property & Casualty": "ביטוח",
    "Credit Services": "אשראי", "Travel Services": "תיירות", "Resorts & Casinos": "נופש וקזינו", "Restaurants": "מסעדות",
    "Entertainment": "בידור", "Telecom Services": "תקשורת", "Building Products & Equipment": "מוצרי בנייה",
    "Engineering & Construction": "הנדסה ובנייה", "Trucking": "הובלה", "Railroads": "רכבות",
    "Integrated Freight & Logistics": "לוגיסטיקה", "Copper": "נחושת", "Chemicals": "כימיקלים",
    "Specialty Chemicals": "כימיקלים מיוחדים", "Packaged Foods": "מזון", "Beverages - Non-Alcoholic": "משקאות",
    "Household & Personal Products": "מוצרי צריכה", "Apparel Retail": "אופנה", "Footwear & Accessories": "הנעלה",
    "Medical Instruments & Supplies": "ציוד רפואי", "Healthcare Plans": "ביטוח בריאות", "Shell Companies": "חברות מעטפת",
    "REIT - Industrial": "נדל\"ן תעשייתי", "REIT - Office": "נדל\"ן משרדים", "REIT - Residential": "נדל\"ן מגורים",
    "REIT - Retail": "נדל\"ן מסחרי", "REIT - Healthcare Facilities": "נדל\"ן רפואי", "REIT - Hotel & Motel": "נדל\"ן מלונות",
    "REIT - Specialty": "נדל\"ן מיוחד", "REIT - Diversified": "נדל\"ן מגוון", "REIT - Mortgage": "קרנות משכנתאות",
    "Real Estate Services": "שירותי נדל\"ן", "Real Estate - Development": "ייזום נדל\"ן", "Real Estate - Diversified": "נדל\"ן מגוון",
    "Consulting Services": "ייעוץ", "Financial Data & Stock Exchanges": "נתונים פיננסיים ובורסות",
    "Advertising Agencies": "פרסום", "Staffing & Employment Services": "כוח אדם", "Specialty Business Services": "שירותים לעסקים",
    "Security & Protection Services": "אבטחה והגנה", "Rental & Leasing Services": "השכרה וליסינג", "Waste Management": "טיפול בפסולת",
    "Conglomerates": "תאגידים מגוונים", "Industrial Distribution": "הפצה תעשייתית", "Metal Fabrication": "עיבוד מתכת",
    "Tools & Accessories": "כלי עבודה", "Farm & Heavy Construction Machinery": "ציוד כבד וחקלאי", "Airports & Air Services": "שדות תעופה ושירותי טיסה",
    "Infrastructure Operations": "תפעול תשתיות", "Pollution & Treatment Controls": "טיפול בזיהום ובמים",
    "Business Equipment & Supplies": "ציוד משרדי", "Financial Conglomerates": "קבוצות פיננסיות",
    "Insurance - Life": "ביטוח חיים", "Insurance - Diversified": "ביטוח", "Insurance - Specialty": "ביטוח מיוחד",
    "Insurance - Reinsurance": "ביטוח משנה", "Insurance Brokers": "סוכנויות ביטוח", "Mortgage Finance": "מימון משכנתאות",
    "Consumer Electronics": "אלקטרוניקה לצרכן", "Electronics & Computer Distribution": "הפצת אלקטרוניקה",
    "Electronic Gaming & Multimedia": "משחקי מחשב", "Publishing": "הוצאה לאור", "Broadcasting": "שידור",
    "Health Information Services": "מידע רפואי", "Medical Care Facilities": "מרכזים רפואיים", "Medical Distribution": "הפצת ציוד רפואי",
    "Pharmaceutical Retailers": "רשתות בתי מרקחת", "Discount Stores": "רשתות דיסקאונט", "Grocery Stores": "רשתות מזון",
    "Food Distribution": "הפצת מזון", "Farm Products": "תוצרת חקלאית", "Confectioners": "ממתקים", "Tobacco": "טבק",
    "Beverages - Brewers": "בירה", "Beverages - Wineries & Distilleries": "יין ואלכוהול", "Education & Training Services": "חינוך והכשרה",
    "Home Improvement Retail": "רשתות לשיפוץ הבית", "Department Stores": "בתי כולבו", "Luxury Goods": "מותגי יוקרה",
    "Apparel Manufacturing": "יצרניות אופנה", "Textile Manufacturing": "טקסטיל", "Furnishings, Fixtures & Appliances": "ריהוט ומוצרי חשמל לבית",
    "Residential Construction": "בניית בתים", "Recreational Vehicles": "רכבי פנאי", "Leisure": "פנאי", "Lodging": "מלונות",
    "Gambling": "הימורים", "Personal Services": "שירותים אישיים", "Packaging & Containers": "אריזות", "Auto & Truck Dealerships": "סוכנויות רכב",
    "Aluminum": "אלומיניום", "Silver": "כסף", "Other Industrial Metals & Mining": "כריית מתכות", "Building Materials": "חומרי בניין",
    "Lumber & Wood Production": "עץ", "Paper & Paper Products": "נייר", "Coking Coal": "פחם", "Thermal Coal": "פחם",
    "Oil & Gas Drilling": "קידוחי נפט וגז", "Utilities - Regulated Gas": "גז", "Utilities - Regulated Water": "מים",
    "Utilities - Diversified": "חשמל ומים", "Utilities - Renewable": "אנרגיה מתחדשת",
    "Utilities - Independent Power Producers": "יצרני חשמל פרטיים",
}


def he_sector(x: str | None) -> str:
    return SECTOR_HE.get(x or "", x or "")


def he_industry(x: str | None) -> str:
    return INDUSTRY_HE.get(x or "", x or "")
