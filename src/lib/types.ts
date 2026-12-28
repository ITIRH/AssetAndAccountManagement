export interface AssetTransaction {
  trans_description: string;
  asset_tag: string;
  trans_date: string;
  asset_description: string;
  serial_number: string;
  first_name?: string | null;
  last_name?: string | null;
  code?: string | null; // Location code e.g. "10.04" or "FLOOR-2"
  department?: string | null;
  purchase_date?: string | null;
  description?: string | null; // Category description e.g. "IT - Laptops"
  note_text?: string | null;
  updated_by?: string | null;
}

export interface ComputerAsset {
  id: string; // asset_tag
  asset_description: string;
  serial_number: string;
  purchase_date: string;
  location: string;
  is_checked_out: string; // 'T' or 'F'
  employee_name?: string | null;
  department_code?: string | null;
}

export interface CheckedOutAsset {
  id: string; // asset_tag
  asset_description: string;
  category: string;
  serial_number: string;
  employee_name: string;
  is_checked_out: 'T';
}

export interface EmployeePossession {
  employee_name: string;
  asset_tag: string;
  item_number: string;
  cadescription: string;
  serial_number: string;
  location?: string;
  department?: string | null;
}

export interface EmployeeCombinedData {
  employee_id: string;
  employee_name: string;
  possession: EmployeePossession[];
  transactions: {
    name: string;
    asset_tag: string;
    asset_description: string;
    department?: string | null;
    checkin: string;
    checkout: string;
    serial_number: string;
  }[];
}

export interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  type: 'employee' | 'asset' | 'serial' | 'model';
  tag?: string;
  serial?: string;
  owner?: string;
  department?: string | null;
  location?: string;
  status?: string;
  url: string;
}

export interface CalculatorItem {
  id: string;
  category: string;
  description: string;
  quantity: number;
  price: number;
}

export interface CalculatorService {
  id: string;
  description: string;
  price: number;
}

export interface UplPositionItem {
  id: string;
  position: string;
  hours: number;
  hourlyRate: number;
}
