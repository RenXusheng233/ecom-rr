'use client'

import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from './ui/form'
import { Input } from './ui/input'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select'
import { Checkbox } from './ui/checkbox'
import { ScrollArea } from './ui/scroll-area'
import type { CategoryType } from '@repo/types'
import {
  ProductFormSchema,
  COLORS,
  SIZES,
  type ProductFormInput,
} from '@repo/types/product-form'
import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import { useAuth } from '@clerk/nextjs'
import { useRouter } from 'next/navigation'
import { adminCatalogApiUrl } from '@/lib/admin-catalog-api'

const fetchCategories = async () => {
  const res = await fetch(`${adminCatalogApiUrl}/categories`)
  if (!res.ok) {
    throw new Error('Failed to fetch categories')
  }
  return await res.json()
}

type ProductFormProps = {
  product?: { id: number; fields: ProductFormInput }
  onSaved?: () => void
  onSavingChange?: (saving: boolean) => void
}

export default function ProductForm({
  product,
  onSaved,
  onSavingChange,
}: ProductFormProps) {
  const router = useRouter()
  const formId = useId()
  const [uploadingColors, setUploadingColors] = useState<string[]>([])
  const form = useForm<ProductFormInput>({
    resolver: zodResolver(ProductFormSchema),
    defaultValues: product?.fields ?? {
      name: '',
      shortDescription: '',
      description: '',
      price: 0,
      categorySlug: '',
      colors: [],
      sizes: [],
      images: {},
    },
  })

  const {
    control,
    formState: { dirtyFields, isDirty },
  } = form

  const { data: categoryData } = useQuery({
    queryKey: ['categories'],
    queryFn: fetchCategories,
  })

  const { getToken } = useAuth()
  const failureMessage = product
    ? 'Failed to update product'
    : 'Failed to add product'
  const mutation = useMutation({
    onMutate: () => onSavingChange?.(true),
    mutationFn: async (data: Partial<ProductFormInput>) => {
      const token = await getToken()
      if (!token) throw new Error('Please sign in again')
      const path = product ? `/products/${product.id}` : '/products'
      const res = await fetch(`${adminCatalogApiUrl}${path}`, {
        method: product ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(data),
      })

      if (!res.ok) {
        const result = await res.json().catch(() => null)
        throw new Error(
          result?.issues?.[0]?.message ?? result?.error ?? failureMessage,
        )
      }
    },
    onSuccess: () => {
      toast.success(
        product
          ? 'Product updated successfully!'
          : 'Product added successfully!',
      )
      router.refresh()
      onSaved?.()
    },
    onError: (error) => {
      toast.error(error.message || failureMessage)
    },
    onSettled: () => onSavingChange?.(false),
  })

  function submit(data: ProductFormInput) {
    if (uploadingColors.length || mutation.isPending) return

    if (!product) {
      mutation.mutate(data)
      return
    }

    const fields = Object.keys(dirtyFields) as (keyof ProductFormInput)[]
    if (fields.length) {
      mutation.mutate(
        Object.fromEntries(fields.map((field) => [field, data[field]])),
      )
    }
  }

  async function uploadImage(file: File, color: string) {
    if (uploadingColors.includes(color)) return
    setUploadingColors((pending) => [...pending, color])
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('upload_preset', 'ecom-rr')
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: 'POST', body: formData },
      )
      const data = await response.json()
      if (!response.ok || typeof data.secure_url !== 'string') {
        throw new Error('Failed to upload image')
      }
      form.setValue(
        'images',
        { ...form.getValues('images'), [color]: data.secure_url },
        {
          shouldDirty: true,
          shouldValidate: true,
        },
      )
    } catch {
      toast.error('Failed to upload image')
    } finally {
      setUploadingColors((pending) =>
        pending.filter((value) => value !== color),
      )
    }
  }

  const renderFormInputField = (
    name: 'name' | 'shortDescription' | 'description' | 'price',
    description: string,
  ) => (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{name.charAt(0).toUpperCase() + name.slice(1)}</FormLabel>
          <FormControl>
            {name === 'description' ? (
              <Textarea {...field} disabled={mutation.isPending} />
            ) : (
              <Input type="text" {...field} disabled={mutation.isPending} />
            )}
          </FormControl>
          <FormDescription>{description}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  )

  return (
    <SheetContent>
      <ScrollArea className="h-screen">
        <SheetHeader>
          <SheetTitle className="mb-4">
            {product ? 'Edit Product' : 'Add Product'}
          </SheetTitle>
          <SheetDescription asChild>
            <Form {...form}>
              <form className="space-y-8" onSubmit={form.handleSubmit(submit)}>
                {renderFormInputField('name', 'Enter the name of the product.')}
                {renderFormInputField(
                  'shortDescription',
                  'Enter the short description of the product.',
                )}
                {renderFormInputField(
                  'description',
                  'Enter the description of the product.',
                )}
                <FormField
                  control={control}
                  name="price"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Price</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          {...field}
                          disabled={mutation.isPending}
                          onChange={(e) =>
                            field.onChange(Number(e.target.value))
                          }
                        />
                      </FormControl>
                      <FormDescription>
                        Enter the price of the product in USD.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {categoryData && (
                  <FormField
                    control={control}
                    name="categorySlug"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category</FormLabel>
                        <FormControl>
                          <Select
                            onValueChange={field.onChange}
                            value={field.value}
                            disabled={mutation.isPending}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select a category" />
                            </SelectTrigger>
                            <SelectContent>
                              {categoryData?.map((cat: CategoryType) => (
                                <SelectItem key={cat.id} value={cat.slug}>
                                  {cat.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormDescription>
                          Select the category of the product.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={control}
                  name="sizes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Sizes</FormLabel>
                      <FormControl>
                        <div className="grid grid-cols-3 gap-4 my-2">
                          {SIZES.map((size) => (
                            <div key={size} className="flex items-center gap-2">
                              <Checkbox
                                id={`${formId}-size-${size}`}
                                disabled={mutation.isPending}
                                checked={field.value?.includes(size)}
                                onCheckedChange={(check) => {
                                  const currValues = field.value || []
                                  field.onChange(
                                    check
                                      ? [...currValues, size]
                                      : currValues.filter(
                                          (val) => val !== size,
                                        ),
                                  )
                                }}
                              />
                              <label
                                htmlFor={`${formId}-size-${size}`}
                                className="text-xs"
                              >
                                {size}
                              </label>
                            </div>
                          ))}
                        </div>
                      </FormControl>
                      <FormDescription>
                        Select the available sizes for the product.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={control}
                  name="colors"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Colors</FormLabel>
                      <FormControl>
                        <div className="space-y-4">
                          <div className="grid grid-cols-3 gap-4 my-2">
                            {COLORS.map((color) => (
                              <div
                                key={color}
                                className="flex items-center gap-2"
                              >
                                <Checkbox
                                  id={`${formId}-color-${color}`}
                                  disabled={mutation.isPending}
                                  checked={field.value?.includes(color)}
                                  onCheckedChange={(check) => {
                                    const currValues = field.value || []
                                    field.onChange(
                                      check
                                        ? [...currValues, color]
                                        : currValues.filter(
                                            (val) => val !== color,
                                          ),
                                    )
                                  }}
                                />
                                <label
                                  htmlFor={`${formId}-color-${color}`}
                                  className="text-xs flex items-center gap-2"
                                >
                                  <div
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: color }}
                                  />
                                  {color}
                                </label>
                              </div>
                            ))}
                          </div>
                        </div>
                      </FormControl>
                      <FormDescription>
                        Select the available colors for the product.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={control}
                  name="images"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Images</FormLabel>
                      <FormControl>
                        <div>
                          {form.watch('colors')?.map((color) => (
                            <div
                              key={color}
                              className="mb-4 flex items-center gap-4"
                            >
                              <div className="flex items-center gap-2">
                                <div
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: color }}
                                />
                                <span className="text-sm font-medium min-w-[60px]">
                                  {color}:
                                </span>
                              </div>
                              <Input
                                type="file"
                                accept="image/*"
                                aria-label={`Image for ${color}`}
                                disabled={
                                  mutation.isPending ||
                                  uploadingColors.includes(color)
                                }
                                onChange={(e) => {
                                  const file = e.target.files?.[0]
                                  if (file) void uploadImage(file, color)
                                }}
                              />
                              {field.value?.[color] ? (
                                <span className="text-green-600 text-sm">
                                  {product ? 'Image ready' : 'Uploaded'}
                                </span>
                              ) : (
                                <span className="text-red-600 text-sm">
                                  Required
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </FormControl>
                    </FormItem>
                  )}
                />
                <Button
                  type="submit"
                  disabled={
                    mutation.isPending ||
                    uploadingColors.length > 0 ||
                    (Boolean(product) && !isDirty)
                  }
                  className="disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {mutation.isPending
                    ? 'Saving...'
                    : product
                      ? 'Save changes'
                      : 'Submit'}
                </Button>
              </form>
            </Form>
          </SheetDescription>
        </SheetHeader>
      </ScrollArea>
    </SheetContent>
  )
}
