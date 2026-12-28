import { ComputerAsset, AssetTransaction, EmployeeCombinedData } from './types';

export const mockComputers: ComputerAsset[] = [
  {
    id: "100452",
    asset_description: "Lenovo ThinkPad T14s Gen 3 Intel i7 16GB 512GB",
    serial_number: "PF3K89A1",
    purchase_date: "2023-04-15T09:00:00.000Z",
    location: "Floor 4 - Desk 42",
    is_checked_out: "T",
    employee_name: "Alexandre Martinez",
    department_code: "Operations"
  },
  {
    id: "100453",
    asset_description: "Dell Latitude 5430 14\" i5 16GB 256GB SSD",
    serial_number: "8DJ31Z2",
    purchase_date: "2020-02-10T11:30:00.000Z", // Expired (>4 years)
    location: "10.04",
    is_checked_out: "F",
    employee_name: null,
    department_code: "IT Support"
  },
  {
    id: "100454",
    asset_description: "HP EliteBook 840 G8 Core i7 32GB 512GB",
    serial_number: "5CD1423X7Q",
    purchase_date: "2021-08-19T08:00:00.000Z",
    location: "Floor 3 - Desk 12",
    is_checked_out: "T",
    employee_name: "Elena Rostova",
    department_code: "Programme Support"
  },
  {
    id: "100455",
    asset_description: "MacBook Pro 14\" M1 Pro 16GB 512GB Space Gray",
    serial_number: "C02G879AMD6R",
    purchase_date: "2022-01-22T14:15:00.000Z",
    location: "Floor 5 - Executive Suite",
    is_checked_out: "T",
    employee_name: "Fatih Yavuz",
    department_code: "ICT & Digital"
  },
  {
    id: "100456",
    asset_description: "Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB 512GB",
    serial_number: "PF29810K",
    purchase_date: "2019-11-05T10:00:00.000Z", // Expired
    location: "10.04",
    is_checked_out: "F",
    employee_name: null,
    department_code: "IT Room"
  },
  {
    id: "100457",
    asset_description: "Dell Latitude 7420 Core i7 16GB 512GB SSD",
    serial_number: "9K2L453",
    purchase_date: "2021-06-12T13:45:00.000Z",
    location: "Floor 2 - Room 204",
    is_checked_out: "T",
    employee_name: "Sarah Jenkins",
    department_code: "Crisis Response"
  },
  {
    id: "100458",
    asset_description: "HP ProBook 450 G7 Core i5 8GB 256GB SSD",
    serial_number: "5CD0129B88",
    purchase_date: "2019-03-14T09:20:00.000Z", // Expired
    location: "10.04",
    is_checked_out: "F",
    employee_name: null,
    department_code: "Storage"
  },
  {
    id: "100459",
    asset_description: "Lenovo ThinkPad L14 Gen 4 Ryzen 7 PRO 16GB 512GB",
    serial_number: "PF4M9021",
    purchase_date: "2024-03-10T10:30:00.000Z",
    location: "Floor 4 - Desk 18",
    is_checked_out: "T",
    employee_name: "Tariq Mansour",
    department_code: "Finance"
  },
  {
    id: "100460",
    asset_description: "Dell OptiPlex 7090 Desktop Micro i7 16GB 512GB",
    serial_number: "4H88KL1",
    purchase_date: "2022-09-01T12:00:00.000Z",
    location: "Floor 1 - Reception Desk",
    is_checked_out: "T",
    employee_name: "Leyla Aydin",
    department_code: "Administration"
  },
  {
    id: "100461",
    asset_description: "Apple iPad Pro 11\" M2 Wi-Fi + Cellular 256GB",
    serial_number: "DMPG4189Q16T",
    purchase_date: "2023-08-20T16:00:00.000Z",
    location: "Executive Office",
    is_checked_out: "T",
    employee_name: "Fatih Yavuz",
    department_code: "ICT & Digital"
  },
  {
    id: "100462",
    asset_description: "Cisco Webex Room Bar Video Conference System",
    serial_number: "FOC251877AB",
    purchase_date: "2023-02-14T11:00:00.000Z",
    location: "Conference Room B",
    is_checked_out: "F",
    employee_name: null,
    department_code: "Facilities"
  },
  {
    id: "100463",
    asset_description: "HP LaserJet Enterprise MFP M528dn Printer",
    serial_number: "CNB4902198",
    purchase_date: "2020-07-18T10:00:00.000Z", // Expired
    location: "Floor 3 Copy Center",
    is_checked_out: "F",
    employee_name: null,
    department_code: "Administration"
  }
];

export const mockEmployeesList: string[] = [
  "Alexandre Martinez,EMP-0101",
  "Elena Rostova,EMP-0102",
  "Fatih Yavuz,EMP-0103",
  "Sarah Jenkins,EMP-0104",
  "Tariq Mansour,EMP-0105",
  "Leyla Aydin,EMP-0106",
  "Carlos Morales,EMP-0107",
  "Amina Diallo,EMP-0108"
];

export const mockAssetTransactions: Record<string, AssetTransaction[]> = {
  "100452": [
    {
      trans_description: "Purchase / Initial Check-In",
      asset_tag: "100452",
      trans_date: "2023-04-15T09:00:00.000Z",
      asset_description: "Lenovo ThinkPad T14s Gen 3 Intel i7 16GB 512GB",
      serial_number: "PF3K89A1",
      first_name: null,
      last_name: null,
      code: "10.04",
      purchase_date: "2023-04-15T09:00:00.000Z",
      description: "IT - Laptops",
      note_text: "Standard staff rollout laptop. Comes with USB-C 65W charger and sleeve.",
      updated_by: "System Admin"
    },
    {
      trans_description: "Check-out to Staff",
      asset_tag: "100452",
      trans_date: "2023-05-02T14:30:00.000Z",
      asset_description: "Lenovo ThinkPad T14s Gen 3 Intel i7 16GB 512GB",
      serial_number: "PF3K89A1",
      first_name: "Alexandre",
      last_name: "Martinez",
      code: "Floor 4 - Desk 42",
      purchase_date: "2023-04-15T09:00:00.000Z",
      description: "IT - Laptops",
      note_text: "Assigned for Operations mission and daily office tasks.",
      updated_by: "IT Helpdesk"
    }
  ],
  "100453": [
    {
      trans_description: "Purchase / Check-In",
      asset_tag: "100453",
      trans_date: "2020-02-10T11:30:00.000Z",
      asset_description: "Dell Latitude 5430 14\" i5 16GB 256GB SSD",
      serial_number: "8DJ31Z2",
      first_name: null,
      last_name: null,
      code: "10.04",
      purchase_date: "2020-02-10T11:30:00.000Z",
      description: "IT - Laptops",
      note_text: "Purchased during 2020 procurement cycle.",
      updated_by: "Finance & Procurement"
    },
    {
      trans_description: "Check-out to Staff",
      asset_tag: "100453",
      trans_date: "2020-02-25T10:00:00.000Z",
      asset_description: "Dell Latitude 5430 14\" i5 16GB 256GB SSD",
      serial_number: "8DJ31Z2",
      first_name: "Elena",
      last_name: "Rostova",
      code: "Floor 2",
      purchase_date: "2020-02-10T11:30:00.000Z",
      description: "IT - Laptops",
      note_text: "Handover completed with signature.",
      updated_by: "IT Helpdesk"
    },
    {
      trans_description: "Return / Check-In to IT Room",
      asset_tag: "100453",
      trans_date: "2024-01-10T16:00:00.000Z",
      asset_description: "Dell Latitude 5430 14\" i5 16GB 256GB SSD",
      serial_number: "8DJ31Z2",
      first_name: null,
      last_name: null,
      code: "10.04",
      purchase_date: "2020-02-10T11:30:00.000Z",
      description: "IT - Laptops",
      note_text: "Replaced with newer model. Cleaned, wiped, and stored in 10.04 for reserve/spare.",
      updated_by: "IT Support"
    }
  ],
  "100455": [
    {
      trans_description: "Procurement Check-In",
      asset_tag: "100455",
      trans_date: "2022-01-22T14:15:00.000Z",
      asset_description: "MacBook Pro 14\" M1 Pro 16GB 512GB Space Gray",
      serial_number: "C02G879AMD6R",
      first_name: null,
      last_name: null,
      code: "10.04",
      purchase_date: "2022-01-22T14:15:00.000Z",
      description: "IT - Laptops",
      note_text: "High-performance machine for ICT and software projects.",
      updated_by: "Procurement Unit"
    },
    {
      trans_description: "Check-out to Staff",
      asset_tag: "100455",
      trans_date: "2022-02-01T09:30:00.000Z",
      asset_description: "MacBook Pro 14\" M1 Pro 16GB 512GB Space Gray",
      serial_number: "C02G879AMD6R",
      first_name: "Fatih",
      last_name: "Yavuz",
      code: "Floor 5 - Executive Suite",
      purchase_date: "2022-01-22T14:15:00.000Z",
      description: "IT - Laptops",
      note_text: "Handover signed. Asset in pristine condition.",
      updated_by: "IT Helpdesk"
    }
  ]
};

export const mockCombinedEmployeeData: Record<string, EmployeeCombinedData> = {
  "EMP-0103": {
    employee_id: "EMP-0103",
    employee_name: "Fatih Yavuz",
    possession: [
      {
        employee_name: "Fatih Yavuz",
        asset_tag: "100455",
        item_number: "MacBook Pro 14\" M1 Pro",
        cadescription: "IT - Laptops",
        serial_number: "C02G879AMD6R"
      },
      {
        employee_name: "Fatih Yavuz",
        asset_tag: "100461",
        item_number: "Apple iPad Pro 11\" M2",
        cadescription: "IT - Mobile devices (Tablets)",
        serial_number: "DMPG4189Q16T"
      }
    ],
    transactions: [
      {
        name: "Fatih Yavuz",
        asset_tag: "100455",
        asset_description: "MacBook Pro 14\" M1 Pro 16GB 512GB",
        department: "ICT & Digital",
        checkin: "January 22, 2022",
        checkout: "February 1, 2022",
        serial_number: "C02G879AMD6R"
      },
      {
        name: "Fatih Yavuz",
        asset_tag: "100461",
        asset_description: "Apple iPad Pro 11\" M2 256GB",
        department: "ICT & Digital",
        checkin: "August 20, 2023",
        checkout: "August 25, 2023",
        serial_number: "DMPG4189Q16T"
      }
    ]
  },
  "EMP-0101": {
    employee_id: "EMP-0101",
    employee_name: "Alexandre Martinez",
    possession: [
      {
        employee_name: "Alexandre Martinez",
        asset_tag: "100452",
        item_number: "Lenovo ThinkPad T14s Gen 3",
        cadescription: "IT - Laptops",
        serial_number: "PF3K89A1"
      }
    ],
    transactions: [
      {
        name: "Alexandre Martinez",
        asset_tag: "100452",
        asset_description: "Lenovo ThinkPad T14s Gen 3 Intel i7",
        department: "Operations",
        checkin: "April 15, 2023",
        checkout: "May 2, 2023",
        serial_number: "PF3K89A1"
      }
    ]
  },
  "EMP-0102": {
    employee_id: "EMP-0102",
    employee_name: "Elena Rostova",
    possession: [
      {
        employee_name: "Elena Rostova",
        asset_tag: "100454",
        item_number: "HP EliteBook 840 G8",
        cadescription: "IT - Laptops",
        serial_number: "5CD1423X7Q"
      }
    ],
    transactions: [
      {
        name: "Elena Rostova",
        asset_tag: "100453",
        asset_description: "Dell Latitude 5430",
        department: "Programme Support",
        checkin: "February 25, 2020",
        checkout: "January 10, 2024",
        serial_number: "8DJ31Z2"
      },
      {
        name: "Elena Rostova",
        asset_tag: "100454",
        asset_description: "HP EliteBook 840 G8",
        department: "Programme Support",
        checkin: "August 19, 2021",
        checkout: "January 11, 2024",
        serial_number: "5CD1423X7Q"
      }
    ]
  }
};
